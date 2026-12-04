using AwesomeAssertions;
using System.Net;
using System.Text.Json;

namespace NyriaNest.Api.Tests.TestSupport;

/// <summary>
/// Reads the API's answers, which come wrapped as <c>{ isSuccess, result, errorMessages }</c>.
/// Use with <c>using static NyriaNest.Api.Tests.TestSupport.ApiResponses;</c>.
/// </summary>
public static class ApiResponses
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The "result" part of the answer.</summary>
    public static async Task<JsonElement> ResultOf(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return doc.RootElement.GetProperty("result").Clone();
    }

    /// <summary>A 400 with <paramref name="message"/> among the answer's errorMessages.</summary>
    public static async Task ShouldBeTurnedDown(HttpResponseMessage response, string message)
    {
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        doc.RootElement.GetProperty("errorMessages").EnumerateArray().Select(e => e.GetString())
            .Should().Contain(message);
    }
}
