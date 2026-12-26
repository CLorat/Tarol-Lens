# Tarol.Lens

The part of [Tarol Lens](https://github.com/CLorat/Tarol-Lens) that runs inside a [Tarol](https://github.com/CLorat/Tarol-Net) host.
With it the lens shows what the product does beside its model, holds its time, workers and lists, and plays the model's tests on it.

**Usually you don't need this package.** The command `tarol-lens` (npm: `@clorat/tarol-lens`) starts the host and brings the same
assembly along. Reference it when somebody else starts the host: an Aspire AppHost, the IDE, a container.

```xml
<PackageReference Include="Tarol.Lens" Version="0.8.0-beta.14" Condition="'$(Configuration)' == 'Debug'" />
```

Start the lens with `tarol-lens live` (a `tarol-lens.json` whose `host` has a `url` and no `run`), and tell the host where it is:

```text
TAROL_LENS_URL=http://127.0.0.1:4800
```

In an Aspire AppHost:

```csharp
builder.AddProject<Projects.Shop_Host>("host").WithEnvironment("TAROL_LENS_URL", "http://127.0.0.1:4800");
```

There is no code to call. What it does and doesn't:

* It attaches only when the host's environment is `Development` and the lens is on this machine. Otherwise it says so and leaves the host alone.
* Without `TAROL_LENS_URL` it does nothing at all.
* A Debug build of the host registers it as a startup hook in its `runtimeconfig.json` (`<TarolLens>false</TarolLens>` turns that off). A Release
  build doesn't, and Native AOT has no startup hooks.
* What it wraps (the outbox, the event feed, the clock, the sign-in) keeps the product's own behaviour. Only the lens that holds the key of the
  running session can name people.
* Same version as `Tarol`: they are released together.

Licence: AGPL-3.0-only; a commercial licence is available from the copyright holder.
