using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyriaNest.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddLoanReminderMarkers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "ReminderEmailSent",
                schema: "library",
                table: "CheckOutItems",
                newName: "OverdueNoticeSentAt");

            migrationBuilder.AddColumn<DateTime>(
                name: "DueSoonReminderSentAt",
                schema: "library",
                table: "CheckOutItems",
                type: "datetime2",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DueSoonReminderSentAt",
                schema: "library",
                table: "CheckOutItems");

            migrationBuilder.RenameColumn(
                name: "OverdueNoticeSentAt",
                schema: "library",
                table: "CheckOutItems",
                newName: "ReminderEmailSent");
        }
    }
}
