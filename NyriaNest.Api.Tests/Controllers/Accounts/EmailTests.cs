using AwesomeAssertions;
using NyriaNest.Api.Tests.TestSupport;
using System.Net;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.Controllers.Accounts;

/// <summary>
/// Security finding 5 (#48): passwords are never emailed.
/// </summary>
public class EmailTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Register_SendsAWelcomeEmail_WithoutThePassword()
    {
        using var client = factory.CreateClient();
        var name = $"new-{Guid.NewGuid():N}"[..12];
        var password = $"Unique-{Guid.NewGuid():N}-1!";

        var response = await client.PostAsJsonAsync("api/UserActions", new
        {
            userName = name,
            firstName = "New",
            lastName = "Reader",
            email = $"{name}@test.local",
            password,
        }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var emailsToNewUser = factory.Email.Invocations
            .Where(i => i.Arguments.Contains($"{name}@test.local"))
            .ToList();
        emailsToNewUser.Should().ContainSingle("the new user gets a welcome email");
        emailsToNewUser.SelectMany(i => i.Arguments).Should().NotContain(password);
    }
}
