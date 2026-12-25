using System.Runtime.CompilerServices;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Tarol.Changes.AspNetCore;
using Tarol.Kernel;
using Tarol.Options;
using Tarol.StronglyTypedId;

namespace Tarol.Lens;

/// <summary>
/// Signs in whom the lens names, whatever the product's own sign-in is: a request with the header <see cref="Header"/> is that
/// person, with those roles, in that tenant. Without a tenant the lens only says who it is where the product takes everybody for one
/// person: its own sign-in runs, and who and which roles are replaced (<see cref="InPlaceOf"/>). The header carries a key only this
/// lens knows (made at its start), so another page or program can't use it. What the person may do is the product's decision, as for
/// everybody.
/// </summary>
sealed class People
{
    public const string Header = "Tarol-Lens-Person";
    const string Scheme = "Tarol.Lens";
    /// <summary>Marks a tenant the lens named, where the application maps its provider's own tenant ids.</summary>
    const string Mark = "lens:";

    volatile byte[]? _key;
    ChangeEndpointOptions? _claims;

    /// <summary>The key of the lens that is connected now.</summary>
    public string Key { set => _key = Encoding.UTF8.GetBytes(value); }

    /// <summary>Whether this host has Tarol's HTTP entries.</summary>
    public bool Wrapped => _claims is not null;

    /// <summary>Before the product's own authentication, and in place of each of its schemes: an endpoint may ask for one by name.</summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    public void Wrap(IServiceCollection services)
    {
        _claims = services.LastOrDefault(d => d.ServiceType == typeof(ChangeEndpointOptions))?.ImplementationInstance as ChangeEndpointOptions;
        if (_claims is null) return;                                   // no HTTP entries
        // an application's own rules read its provider's tokens; the lens' people don't come from there
        if (_claims.Actor is { } actor) _claims.Actor = user => IsMine(user) ? Actor.User(user.FindFirst("sub")!.Value) : actor(user);
        if (_claims.Tenant is { } tenant)
            _claims.Tenant = value => !value.StartsWith(Mark, StringComparison.Ordinal) ? tenant(value) : Id<ITenant>.TryParse(value[Mark.Length..], null, out var id) ? id : Option.None;
        services.AddSingleton<IStartupFilter>(new Door(this));
        for (var i = services.Count - 1; i >= 0; i--)
            if (services[i] is { ServiceType: var type, IsKeyedService: false } d && type == typeof(IAuthenticationService))
                services[i] = new ServiceDescriptor(typeof(IAuthenticationService), p => new Authentication(this, (IAuthenticationService)(d.ImplementationInstance ?? d.ImplementationFactory?.Invoke(p) ?? ActivatorUtilities.CreateInstance(p, d.ImplementationType!))), d.Lifetime);
    }

    static bool IsMine(ClaimsPrincipal user) => user.Identity?.AuthenticationType == Scheme;

    /// <summary>Whom the lens named. Without a tenant (it names one for a test) it is the one the product's own sign-in gives.</summary>
    sealed record Named(string User, string[] Roles, string? Tenant);

    /// <summary>Whom the lens named in this request; <see langword="null"/>: nobody, or not with this lens' key.</summary>
    Named? Of(HttpContext http)
    {
        if (_claims is null || http.Request.Headers[Header].ToString() is not { Length: > 0 } value || _key is not { } key) return null;
        JsonElement who;
        try { who = JsonDocument.Parse(Convert.FromBase64String(value)).RootElement; } catch (Exception e) when (e is FormatException or JsonException) { return null; }
        if (who.ValueKind != JsonValueKind.Object || !who.TryGetProperty("key", out var given) || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given.GetString() ?? ""), key)) return null;
        return new Named(who.GetProperty("user").GetString()!, [.. who.GetProperty("roles").EnumerateArray().Select(r => r.GetString()!)], who.TryGetProperty("tenant", out var tenant) ? tenant.GetString() : null);
    }

    ClaimsPrincipal Person(Named who, params IEnumerable<Claim> more)
    {
        var claims = new List<Claim>(more) { new("sub", who.User) };
        if (who.Tenant is { } tenant) claims.Add(new(_claims!.TenantClaim, (_claims.Tenant is null ? "" : Mark) + tenant));
        if (_claims!.SubjectClaim != "sub") claims.Add(new(_claims.SubjectClaim, who.User));
        foreach (var role in who.Roles) claims.Add(new("role", role));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, Scheme, "sub", "role"));
    }

    /// <summary>The person in place of the one the product took this request for; everything else the product says of them stays, the tenant first of all.</summary>
    ClaimsPrincipal InPlaceOf(ClaimsPrincipal own, Named who)
    {
        string[] mine = ["sub", "role", "name", "preferred_username", "email", _claims!.SubjectClaim, .. own.Identities.SelectMany(i => new[] { i.NameClaimType, i.RoleClaimType })];
        return Person(who, own.Claims.Where(c => !mine.Contains(c.Type)));
    }

    sealed class Door(People people) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use(async (http, rest) => { if (people.Of(http) is { Tenant: not null } who) http.User = people.Person(who); await rest(http); });
            next(app);
        };
    }

    sealed class Authentication(People people, IAuthenticationService inner) : IAuthenticationService
    {
        public async Task<AuthenticateResult> AuthenticateAsync(HttpContext context, string? scheme)
        {
            var who = people.Of(context);
            if (who is { Tenant: not null }) return AuthenticateResult.Success(new AuthenticationTicket(people.Person(who), scheme ?? Scheme));
            var own = await inner.AuthenticateAsync(context, scheme);
            return who is null || own.Principal is null || await SignedIn(context, own.Ticket!) ? own : AuthenticateResult.Success(new AuthenticationTicket(people.InPlaceOf(own.Principal, who), own.Properties, own.Ticket!.AuthenticationScheme));
        }

        /// <summary>Whether somebody signed in in this pane, by hand or by the page: they stay who they are.</summary>
        static async Task<bool> SignedIn(HttpContext context, AuthenticationTicket ticket)
            => context.Request.Headers.Authorization.Count > 0
                || (await context.RequestServices.GetRequiredService<IAuthenticationSchemeProvider>().GetSchemeAsync(ticket.AuthenticationScheme))?.HandlerType is { } handler && typeof(CookieAuthenticationHandler).IsAssignableFrom(handler);
        public Task ChallengeAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => inner.ChallengeAsync(context, scheme, properties);
        public Task ForbidAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => inner.ForbidAsync(context, scheme, properties);
        public Task SignInAsync(HttpContext context, string? scheme, ClaimsPrincipal principal, AuthenticationProperties? properties) => inner.SignInAsync(context, scheme, principal, properties);
        public Task SignOutAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => inner.SignOutAsync(context, scheme, properties);
    }
}
