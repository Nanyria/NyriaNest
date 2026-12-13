using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyriaNest.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddWorks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // #187: reviews and ratings belong to the work (books with the same title and author,
            // case and extra spaces ignored), and the stars move into the review. The data is moved
            // before anything is dropped.
            migrationBuilder.DropForeignKey(
                name: "FK_ReviewItems_Books_BookId",
                schema: "library",
                table: "ReviewItems");

            migrationBuilder.AlterColumn<int>(
                name: "BookId",
                schema: "library",
                table: "ReviewItems",
                type: "int",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "int");

            migrationBuilder.AddColumn<int>(
                name: "Rating",
                schema: "library",
                table: "ReviewItems",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "WorkId",
                schema: "library",
                table: "ReviewItems",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "WorkId",
                schema: "library",
                table: "Books",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.CreateTable(
                name: "Works",
                schema: "library",
                columns: table => new
                {
                    WorkId = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1001, 1"),
                    Title = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Author = table.Column<string>(type: "nvarchar(75)", maxLength: 75, nullable: false),
                    NormalizedTitle = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    NormalizedAuthor = table.Column<string>(type: "nvarchar(75)", maxLength: 75, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Works", x => x.WorkId);
                });

            // The seeded e-book's work (HasData)
            migrationBuilder.InsertData(
                schema: "library",
                table: "Works",
                columns: new[] { "WorkId", "Author", "NormalizedAuthor", "NormalizedTitle", "Title" },
                values: new object[] { 1001, "Diana Wynne Jones", "diana wynne jones", "howl's moving castle", "Howl's Moving Castle" });

            // A work for every other title and author, spelled as the oldest copy spells them
            migrationBuilder.Sql($"""
                WITH Normalized AS (
                    SELECT BookId, Title, Author, {Normalize("Title")} AS NT, {Normalize("Author")} AS NA
                    FROM library.Books),
                FirstCopies AS (
                    SELECT *, ROW_NUMBER() OVER (PARTITION BY NT, NA ORDER BY BookId) AS CopyNumber
                    FROM Normalized)
                INSERT INTO library.Works (Title, Author, NormalizedTitle, NormalizedAuthor)
                SELECT LTRIM(RTRIM(Title)), LTRIM(RTRIM(Author)), NT, NA
                FROM FirstCopies f
                WHERE CopyNumber = 1
                  AND NOT EXISTS (SELECT 1 FROM library.Works w WHERE w.NormalizedTitle = f.NT AND w.NormalizedAuthor = f.NA);
                """);

            // Each book to its work, and each review to its book's work
            migrationBuilder.Sql($"""
                UPDATE b SET WorkId = w.WorkId
                FROM library.Books b
                JOIN library.Works w ON w.NormalizedTitle = {Normalize("b.Title")} AND w.NormalizedAuthor = {Normalize("b.Author")};
                """);
            migrationBuilder.Sql("""
                UPDATE r SET WorkId = b.WorkId
                FROM library.ReviewItems r
                JOIN library.Books b ON b.BookId = r.BookId;
                """);

            // The stars into the review: the old 0-10 scale is already half stars, but ½ star is the lowest now
            migrationBuilder.Sql("""
                UPDATE r SET Rating = CASE WHEN ri.Rating < 1 THEN 1 WHEN ri.Rating > 10 THEN 10 ELSE ri.Rating END
                FROM library.ReviewItems r
                JOIN library.RatingItems ri ON ri.ReviewItemId = r.Id;
                """);

            migrationBuilder.DropTable(
                name: "RatingItems",
                schema: "library");

            migrationBuilder.CreateIndex(
                name: "IX_ReviewItems_WorkId",
                schema: "library",
                table: "ReviewItems",
                column: "WorkId");

            migrationBuilder.CreateIndex(
                name: "IX_Books_WorkId",
                schema: "library",
                table: "Books",
                column: "WorkId");

            migrationBuilder.CreateIndex(
                name: "IX_Works_NormalizedTitle_NormalizedAuthor",
                schema: "library",
                table: "Works",
                columns: new[] { "NormalizedTitle", "NormalizedAuthor" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_Books_Works_WorkId",
                schema: "library",
                table: "Books",
                column: "WorkId",
                principalSchema: "library",
                principalTable: "Works",
                principalColumn: "WorkId",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_ReviewItems_Books_BookId",
                schema: "library",
                table: "ReviewItems",
                column: "BookId",
                principalSchema: "library",
                principalTable: "Books",
                principalColumn: "BookId",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_ReviewItems_Works_WorkId",
                schema: "library",
                table: "ReviewItems",
                column: "WorkId",
                principalSchema: "library",
                principalTable: "Works",
                principalColumn: "WorkId",
                onDelete: ReferentialAction.Restrict);
        }

        // Work.Normalize in SQL: tabs and line breaks to spaces, runs of spaces to one
        // (CHAR(7) marks them), trimmed and lower case
        private static string Normalize(string column) =>
            $"LOWER(LTRIM(RTRIM(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE({column}, CHAR(9), ' '), CHAR(10), ' '), CHAR(13), ' '), ' ', ' ' + CHAR(7)), CHAR(7) + ' ', ''), CHAR(7), ''))))";

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Books_Works_WorkId",
                schema: "library",
                table: "Books");

            migrationBuilder.DropForeignKey(
                name: "FK_ReviewItems_Books_BookId",
                schema: "library",
                table: "ReviewItems");

            migrationBuilder.DropForeignKey(
                name: "FK_ReviewItems_Works_WorkId",
                schema: "library",
                table: "ReviewItems");

            migrationBuilder.DropTable(
                name: "Works",
                schema: "library");

            migrationBuilder.DropIndex(
                name: "IX_ReviewItems_WorkId",
                schema: "library",
                table: "ReviewItems");

            migrationBuilder.DropIndex(
                name: "IX_Books_WorkId",
                schema: "library",
                table: "Books");

            migrationBuilder.DropColumn(
                name: "Rating",
                schema: "library",
                table: "ReviewItems");

            migrationBuilder.DropColumn(
                name: "WorkId",
                schema: "library",
                table: "ReviewItems");

            migrationBuilder.DropColumn(
                name: "WorkId",
                schema: "library",
                table: "Books");

            migrationBuilder.AlterColumn<int>(
                name: "BookId",
                schema: "library",
                table: "ReviewItems",
                type: "int",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "int",
                oldNullable: true);

            migrationBuilder.CreateTable(
                name: "RatingItems",
                schema: "library",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1001, 1"),
                    ReviewItemId = table.Column<int>(type: "int", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Rating = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RatingItems", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RatingItems_ReviewItems_ReviewItemId",
                        column: x => x.ReviewItemId,
                        principalSchema: "library",
                        principalTable: "ReviewItems",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RatingItems_ReviewItemId",
                schema: "library",
                table: "RatingItems",
                column: "ReviewItemId",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_ReviewItems_Books_BookId",
                schema: "library",
                table: "ReviewItems",
                column: "BookId",
                principalSchema: "library",
                principalTable: "Books",
                principalColumn: "BookId",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
