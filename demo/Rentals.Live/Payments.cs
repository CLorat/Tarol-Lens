using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Rentals;
using Tarol.Changes;
using Tarol.Changes.AspNetCore;
using Tarol.Messaging;
using Tarol.Persistence;
using Tarol.Results;
using Tarol.StronglyTypedId;

[assembly: GenerateTarolModule("Payments")]

namespace Rentals.Live;

// The payment service outside, as a product adds one by hand: the model doesn't know it. An issued invoice is sent there to be
// collected (an effect); that it was paid comes back later (a webhook). It knows nothing of the lens.

/// <summary>What the payment service is asked: collect this much for this invoice.</summary>
sealed record PaymentRequest(Guid Invoice, decimal Amount);

/// <summary>What the payment service tells when the money is there.</summary>
public sealed record PaymentSucceeded(Guid Invoice, decimal Amount);

/// <summary>The invoice was paid: the payment service says so.</summary>
public sealed partial record PaymentReceived(Id<Invoice> Invoice) : IChange<Invoice>
{
    [Webhook("payments", "payment.succeeded", Version = "1")]
    public static PaymentReceived From(PaymentSucceeded paid) => new((Id<Invoice>)paid.Invoice);

    // the same payment reported under a new id is no mistake: the sender would try again until it gives up
    public Result Execute(Invoice invoice, ChangeContext context) => invoice.Paid ? Result.Success() : invoice.SettleInvoice();
}

/// <summary>Sends an issued invoice to the payment service; the key keeps a second attempt from collecting twice.</summary>
sealed class CollectPayment(HttpClient http) : IEffect<Invoice.Issued>
{
    public async ValueTask<Result> Run(Invoice.Issued domainEvent, EffectContext context, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "payments")
        {
            Content = JsonContent.Create(new PaymentRequest(context.Recorded.StreamId, domainEvent.Amount.Value), PaymentsJson.Default.PaymentRequest),
            Headers = { { "Idempotency-Key", context.IdempotencyKey } },
        };
        using var answer = await http.SendAsync(request, cancellationToken);
        return answer.StatusCode switch
        {
            < HttpStatusCode.MultipleChoices => Result.Success(),
            HttpStatusCode.UnprocessableEntity => Invalid.Field("Invoice", "Payments.Refused", "The payment service refuses this invoice."),
            _ => Error.Unavailable("Payments.Down", $"The payment service answers {(int)answer.StatusCode}."),
        };
    }
}

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(PaymentRequest))]
[JsonSerializable(typeof(PaymentSucceeded))]
[JsonSerializable(typeof(PaymentReceived))]
sealed partial class PaymentsJson : JsonSerializerContext;

static class Payments
{
    /// <summary>The payment service at Payments:Url, whose webhook secret is in Webhooks:Senders:payments:Secrets. Without an address there is none.</summary>
    public static void AddPayments(this TarolBuilder tarol, IConfiguration configuration)
    {
        tarol.Services.Configure<WebhookOptions>(configuration.GetSection("Webhooks"));
        tarol.Services.PostConfigure<WebhookOptions>(o => { if (o.Senders.TryGetValue("payments", out var sender)) sender.Tenant ??= Guid.Parse(DevSignIn.Tenant); });
        if (configuration["Payments:Url"] is not { Length: > 0 } url) return;
        tarol.Services.AddHttpClient<CollectPayment>(http => http.BaseAddress = new Uri(url + "/"));
        tarol.AddMessaging("rentals", m => m.Effect<Invoice.Issued, CollectPayment>("collect-payment").UseInMemoryTransport());
    }
}
