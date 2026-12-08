using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyriaNest.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddNotificationRelatedUser : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "RelatedUserId",
                schema: "library",
                table: "NotificationItems",
                type: "nvarchar(450)",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_NotificationItems_RelatedUserId",
                schema: "library",
                table: "NotificationItems",
                column: "RelatedUserId");

            migrationBuilder.AddForeignKey(
                name: "FK_NotificationItems_AspNetUsers_RelatedUserId",
                schema: "library",
                table: "NotificationItems",
                column: "RelatedUserId",
                principalSchema: "identity",
                principalTable: "AspNetUsers",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_NotificationItems_AspNetUsers_RelatedUserId",
                schema: "library",
                table: "NotificationItems");

            migrationBuilder.DropIndex(
                name: "IX_NotificationItems_RelatedUserId",
                schema: "library",
                table: "NotificationItems");

            migrationBuilder.DropColumn(
                name: "RelatedUserId",
                schema: "library",
                table: "NotificationItems");
        }
    }
}
