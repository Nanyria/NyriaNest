using System.ComponentModel.DataAnnotations;

namespace NyriaNest.Application.DTOs.Users
{
    /// <summary>"Delete my account" (#90): the user's password, to be sure it's them.</summary>
    public class DeleteAccountDto
    {
        [Required]
        public string Password { get; set; } = "";
    }
}
