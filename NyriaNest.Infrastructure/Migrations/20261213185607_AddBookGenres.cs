using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyriaNest.Infrastructure.Migrations
{
    /// <summary>
    /// #136: a book can have several genres. Each book's one genre is copied into the new
    /// BookGenres table before Books.Genre is dropped. Back up the database first.
    /// </summary>
    public partial class AddBookGenres : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "BookGenres",
                schema: "library",
                columns: table => new
                {
                    BookId = table.Column<int>(type: "int", nullable: false),
                    Genre = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_BookGenres", x => new { x.BookId, x.Genre });
                    table.ForeignKey(
                        name: "FK_BookGenres_Books_BookId",
                        column: x => x.BookId,
                        principalSchema: "library",
                        principalTable: "Books",
                        principalColumn: "BookId",
                        onDelete: ReferentialAction.Cascade);
                });

            // Every book keeps the genre it has, the seeded e-book 1004 (Fantasy) included,
            // so the seed row isn't inserted separately. None (0) isn't a genre any more:
            // a book with None gets no row, and its edit page asks for a genre.
            migrationBuilder.Sql(
                "INSERT INTO [library].[BookGenres] ([BookId], [Genre]) " +
                "SELECT [BookId], [Genre] FROM [library].[Books] WHERE [Genre] <> 0;");

            migrationBuilder.DropColumn(
                name: "Genre",
                schema: "library",
                table: "Books");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "Genre",
                schema: "library",
                table: "Books",
                type: "int",
                nullable: false,
                defaultValue: 0);

            // Back to one genre per book: the lowest-numbered one it has (None when it has none)
            migrationBuilder.Sql(
                "UPDATE b SET [Genre] = g.[Genre] FROM [library].[Books] b " +
                "JOIN (SELECT [BookId], MIN([Genre]) AS [Genre] FROM [library].[BookGenres] GROUP BY [BookId]) g " +
                "ON g.[BookId] = b.[BookId];");

            migrationBuilder.DropTable(
                name: "BookGenres",
                schema: "library");
        }
    }
}
