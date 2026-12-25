using System.Runtime.CompilerServices;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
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
/// person, with those roles, in that tenant. The header carries a key only this lens knows (made at its start), so another page or
/// program can't use it. What the person may do is the product's decision, as for everybody.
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

    /// <summary>Whom the lens named in this request; <see langword="null"/>: nobody, or not with this lens' key.</summary>
    ClaimsPrincipal? Of(HttpContext http)
    {
        if (_claims is null || http.Request.Headers[Header].ToString() is not { Length: > 0 } value || _key is not { } key) return null;
        JsonElement who;
        try { who = JsonDocument.Parse(Convert.FromBase64String(value)).RootElement; } catch (Exception e) when (e is FormatException or JsonException) { return null; }
        if (who.ValueKind != JsonValueKind.Object || !who.TryGetProperty("key", out var given) || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given.GetString() ?? ""), key)) return null;
        var user = who.GetProperty("user").GetString()!;
        var claims = new List<Claim> { new("sub", user), new(_claims.TenantClaim, (_claims.Tenant is null ? "" : Mark) + who.GetProperty("tenant").GetString()) };
        if (_claims.SubjectClaim != "sub") claims.Add(new(_claims.SubjectClaim, user));
        foreach (var role in who.GetProperty("roles").EnumerateArray()) claims.Add(new("role", role.GetString()!));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, Scheme, "sub", "role"));
    }

    sealed class Door(People people) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use(async (http, rest) => { if (people.Of(http) is { } person) http.User = person; await rest(http); });
            next(app);
        };
    }

    sealed class Authentication(People people, IAuthenticationService inner) : IAuthenticationService
    {
        public Task<AuthenticateResult> AuthenticateAsync(HttpContext context, string? scheme)
            => people.Of(context) is { } person ? Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(person, scheme ?? Scheme))) : inner.AuthenticateAsync(context, scheme);
        public Task ChallengeAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => inner.ChallengeAsync(context, scheme, properties);
        public Task ForbidAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => inner.ForbidAsync(context, scheme, properties);
        public Task SignInAsync(HttpContext context, string? scheme, ClaimsPrincipal principal, AuthenticationProperties? properties) => inner.SignInAsync(context, scheme, principal, properties);
        public Task SignOutAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => inner.SignOutAsync(context, scheme, properties);
    }
}
