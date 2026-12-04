using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyriaNest.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class MoveLostOutOfAdminStatus : Migration
    {
        /// <inheritdoc />
        // #134: Lost is the book's own BookStatus now, and AdminStatus is Removed only.
        // 6 = BookStatusEnum.Lost. The note stays in the book's status history.
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
UPDATE library.Books
SET BookStatus = 6, AdminStatus = NULL, AdminStatusSetAt = NULL, AdminStatusNotes = NULL
WHERE AdminStatus = 6;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // A lost book that isn't Removed goes back to an admin Lost (the set time and note aren't restored)
            migrationBuilder.Sql(@"
UPDATE library.Books
SET AdminStatus = 6, AdminStatusSetAt = SYSUTCDATETIME()
WHERE BookStatus = 6 AND AdminStatus IS NULL;");
        }
    }
}
