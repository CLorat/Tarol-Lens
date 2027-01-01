using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;
using Rentals;
using Rentals.Live;
using Tarol.Changes;
using Tarol.Changes.AspNetCore;
using Tarol.Files;
using Tarol.Files.Npgsql;
using Tarol.Persistence;
using Tarol.Persistence.Npgsql;
using Tarol.Queries;
using Tarol.Queries.Npgsql;
using Tarol.Sagas;
using Tarol.Search;
using Tarol.Security;

// Rentals.Host of Tarol-Language's example, with its reactions running. It knows nothing of the lens.
var builder = WebApplication.CreateSlimBuilder(args);
// The rental's photo (Photo in the model): every file is encrypted with its tenant's key. In memory, keys made at startup: the
// files and links of this host live as long as the process. In production: UseNpgsqlKeyStore() with the master key from a
// secret store, UseNpgsqlBlobStore() (Tarol.Files.Npgsql), and Tarol:Files:Links:Keys from configuration, the same on every instance.
builder.Services.AddSingleton<IKeyStore>(p => new InMemoryKeyStore(
    new ConfiguredKeyEncryptionKey("dev", RandomNumberGenerator.GetBytes(32)), p.GetRequiredService<TimeProvider>()));
builder.Services.Configure<FileLinkOptions>(o => o.Keys.Add(Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))));
// In memory, or in PostgreSQL when there is a connection string: ConnectionStrings__Rentals.
var database = builder.Configuration.GetConnectionString("Rentals");
var tarol = builder.Services.AddTarol(Rentals.GeneratedModule.Module.With(new SecurityModule(RentalsSecurity.Map)), Rentals.Live.GeneratedModule.Module);
// Reactions=false: nothing reacts to an event, as in a product whose model has no reactions
var reacts = builder.Configuration.GetValue("Reactions", true);
if (reacts) tarol.WithReactions(Rentals.GeneratedReactions.Set);
tarol.UseNpgsqlOrInMemoryStore(database, builder.Environment);
if (reacts) tarol.AddReactionWorker();
tarol = (database is null ? tarol.UseInMemoryReadModels() : tarol.UseNpgsqlReadModels())
    // FreshSignIn=true: a rental asks for a security key within the last five minutes, as `signIn within 5 min with hwk` in the model would
    .AddSecurity(roles => { if (builder.Configuration.GetValue<bool>("FreshSignIn")) roles.FreshSignIn<StartRental>(TimeSpan.FromMinutes(5), "hwk"); })
    .AddEndpoints()
    .AddFindings(f => f.Add(RentalsFindings.Rules))
    // global search over the model's searchable aggregates (RentalsSearch); in memory here, UseNpgsqlSearch() in production
    .AddSearch(s => s.AddRentals())
    .UseInMemorySearch()
    .AddFiles();
// the pictures of a repair guide and of a plan are kept in the commit of the event that shows them, so they lie where the events do
tarol = (database is null ? tarol.UseInMemoryBlobStore() : tarol.UseNpgsqlBlobStore()).AddScopedFiles();
// the lists of the model, projected in this process (one host for writes and reads)
tarol.AddProjections(p => p.AddModules());
builder.Services.AddRentalsRules();
builder.Services.AddRentalsFiles();
tarol.AddPayments(builder.Configuration);
// Development only: a sign-in for the browser's end-to-end tests (Tarol-Svelte apps/screens), never in production. DevSignIn:Everybody=<user>:<role>
// takes every request for that one person, as some products do in development; who has the cookie of a sign-in stays who they are.
if (builder.Environment.IsDevelopment())
    builder.Services.AddAuthentication(DevSignIn.Name).AddCookie()
        .AddScheme<DevSignIn.Settings, DevSignIn>(DevSignIn.Name, o =>
        {
            o.Everybody = builder.Configuration["DevSignIn:Everybody"];
            o.SignedInAt = builder.Configuration["DevSignIn:SignedInAt"];
            o.ForwardDefaultSelector = http => http.Request.Cookies.Keys.Any(k => k.StartsWith(".AspNetCore.", StringComparison.Ordinal)) ? "Cookies" : null;
        });
else
    builder.Services.AddAuthentication();
builder.Services.AddAuthorization();

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.MapModules();
app.MapRepairGuidePictures();
app.MapPlanPictures();
app.MapTarolFindings();
app.MapTarolSearch();
if (app.Environment.IsDevelopment())
    app.MapGet("/dev/sign-in", http => http.SignInAsync("Cookies", DevSignIn.Person(http.Request.Query["as"].ToString())!));


app.Run();

/// <summary>
/// The development sign-in: <c>Authorization: Bearer dev:&lt;user&gt;:&lt;role&gt;[,&lt;role&gt;]</c> is that user with those roles
/// in one fixed tenant. Registered in the Development environment only.
/// </summary>
sealed class DevSignIn(IOptionsMonitor<DevSignIn.Settings> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<DevSignIn.Settings>(options, logger, encoder)
{
    public sealed class Settings : AuthenticationSchemeOptions { public string? Everybody { get; set; } public string? SignedInAt { get; set; } }

    public const string Name = "Dev";
    public const string Tenant = "0193f5a0-0000-7000-8000-000000000001";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var header = Request.Headers.Authorization.ToString();
        if ((header.StartsWith("Bearer dev:", StringComparison.Ordinal) ? header["Bearer dev:".Length..] : Options.Everybody) is not { } who) return Task.FromResult(AuthenticateResult.NoResult());
        if (Person(who) is not { } person) return Task.FromResult(AuthenticateResult.Fail("dev:<user>:<roles>"));
        // when they signed in (seconds since 1970), with a security key: for a host whose sign-in says so
        if (Options.SignedInAt is { } at) ((ClaimsIdentity)person.Identity!).AddClaims([new("auth_time", at), new("amr", "hwk")]);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(person, Name)));
    }

    /// <summary><c>&lt;user&gt;:&lt;role&gt;[,&lt;role&gt;]</c></summary>
    public static ClaimsPrincipal? Person(string who)
    {
        if (who.Split(':') is not [{ Length: > 0 } user, var roles]) return null;
        var claims = new List<Claim> { new("sub", user), new("tenant", Tenant) };
        claims.AddRange(roles.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(r => new Claim("role", r)));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, Name, "sub", "role"));
    }
}
