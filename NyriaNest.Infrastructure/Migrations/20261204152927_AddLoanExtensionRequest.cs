using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyriaNest.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddLoanExtensionRequest : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "ExtensionRequestedAt",
                schema: "library",
                table: "CheckOutItems",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "RequestedDueDate",
                schema: "library",
                table: "CheckOutItems",
                type: "datetime2",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ExtensionRequestedAt",
                schema: "library",
                table: "CheckOutItems");

            migrationBuilder.DropColumn(
                name: "RequestedDueDate",
                schema: "library",
                table: "CheckOutItems");
        }
    }
}
