using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Infrastructure.Data
{
    public class AppDbContext : IdentityDbContext<User>, IAppDbContext
    {
        public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
        {

        }

        public Task<IDbContextTransaction> BeginTransactionAsync(CancellationToken cancellationToken = default) =>
            Database.BeginTransactionAsync(cancellationToken);

        // #187: every book belongs to the work its title and author name, so each save links the
        // books it adds, or whose title or author it changes, to theirs. Here rather than in the
        // services, so books added anywhere (the services, the seeder, the tests) get one.
        public override int SaveChanges(bool acceptAllChangesOnSuccess)
        {
            foreach (var book in BooksNeedingAWork())
                book.Work = Works.Local.FirstOrDefault(w => w.Matches(book.Title, book.Author) && Entry(w).State != EntityState.Deleted)
                    ?? FindWork(book).FirstOrDefault()
                    ?? Works.Add(Work.For(book.Title, book.Author)).Entity;
            return base.SaveChanges(acceptAllChangesOnSuccess);
        }

        public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
        {
            foreach (var book in BooksNeedingAWork())
                book.Work = Works.Local.FirstOrDefault(w => w.Matches(book.Title, book.Author) && Entry(w).State != EntityState.Deleted)
                    ?? await FindWork(book).FirstOrDefaultAsync(cancellationToken)
                    ?? Works.Add(Work.For(book.Title, book.Author)).Entity;
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        }

        private List<Book> BooksNeedingAWork() => ChangeTracker.Entries<Book>()
            .Where(e => e.State == EntityState.Added
                || (e.State == EntityState.Modified
                    && (e.Property(b => b.Title).IsModified || e.Property(b => b.Author).IsModified)))
            .Select(e => e.Entity)
            .ToList();

        private IQueryable<Work> FindWork(Book book)
        {
            var title = Work.Normalize(book.Title);
            var author = Work.Normalize(book.Author);
            return Works.Where(w => w.NormalizedTitle == title && w.NormalizedAuthor == author);
        }

        public DbSet<Book> Books { get; set; }
        public DbSet<ReviewItem> ReviewItems { get; set; }
        public DbSet<ReviewReport> ReviewReports { get; set; }
        public DbSet<Work> Works { get; set; }
        public DbSet<ReadingListItem> ReadingListItems { get; set; }
        public DbSet<StatusHistoryItem> StatusHistoryItems { get; set; }
        public DbSet<CheckedOutItem> CheckOutItems { get; set; }
        public DbSet<ReservationItem> ReservationItems { get; set; }
        public DbSet<NotificationItem> NotificationItems { get; set; }
        public DbSet<NotificationPreference> NotificationPreferences { get; set; }
        public DbSet<Friendship> Friendships { get; set; }
        public DbSet<BorrowRequest> BorrowRequests { get; set; }
        public DbSet<ReadingProgress> ReadingProgress { get; set; }

        private const string IdentitySchema = "identity";
        private const string LibrarySchema = "library";

        // #59: login data goes in "identity", library data in "library". Every new table needs a line
        // here (SchemaTests fails otherwise). The migrations history table stays in dbo.
        // Raw SQL must name the schema, and IDENTITY is a T-SQL keyword: write [identity].[AspNetUsers].
        private static void MapSchemas(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<User>().ToTable("AspNetUsers", IdentitySchema);
            modelBuilder.Entity<IdentityRole>().ToTable("AspNetRoles", IdentitySchema);
            modelBuilder.Entity<IdentityUserRole<string>>().ToTable("AspNetUserRoles", IdentitySchema);
            modelBuilder.Entity<IdentityUserClaim<string>>().ToTable("AspNetUserClaims", IdentitySchema);
            modelBuilder.Entity<IdentityUserLogin<string>>().ToTable("AspNetUserLogins", IdentitySchema);
            modelBuilder.Entity<IdentityUserToken<string>>().ToTable("AspNetUserTokens", IdentitySchema);
            modelBuilder.Entity<IdentityRoleClaim<string>>().ToTable("AspNetRoleClaims", IdentitySchema);

            modelBuilder.Entity<Book>().ToTable("Books", LibrarySchema);
            modelBuilder.Entity<BookGenre>().ToTable("BookGenres", LibrarySchema);
            modelBuilder.Entity<CheckedOutItem>().ToTable("CheckOutItems", LibrarySchema);
            modelBuilder.Entity<ReservationItem>().ToTable("ReservationItems", LibrarySchema);
            modelBuilder.Entity<StatusHistoryItem>().ToTable("StatusHistoryItems", LibrarySchema);
            modelBuilder.Entity<ReviewItem>().ToTable("ReviewItems", LibrarySchema);
            modelBuilder.Entity<ReviewReport>().ToTable("ReviewReports", LibrarySchema);
            modelBuilder.Entity<Work>().ToTable("Works", LibrarySchema);
            modelBuilder.Entity<ReadingListItem>().ToTable("FavoriteItems", LibrarySchema); // the old name, kept: no migration
            modelBuilder.Entity<NotificationItem>().ToTable("NotificationItems", LibrarySchema);
            modelBuilder.Entity<NotificationPreference>().ToTable("NotificationPreferences", LibrarySchema);
            modelBuilder.Entity<Friendship>().ToTable("Friendships", LibrarySchema);
            modelBuilder.Entity<BorrowRequest>().ToTable("BorrowRequests", LibrarySchema);
            modelBuilder.Entity<ReadingProgress>().ToTable("ReadingProgress", LibrarySchema);
        }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            MapSchemas(modelBuilder);

            // ReviewItem: User (many reviews per user)
            modelBuilder.Entity<ReviewItem>()
                .HasOne(r => r.User)
                .WithMany(u => u.Reviews)
                .HasForeignKey(r => r.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            // ReviewItem: Book, the copy reviewed. Reviews belong to the work (#187), so they
            // stay when the copy goes.
            modelBuilder.Entity<ReviewItem>()
                .HasOne(r => r.Book)
                .WithMany(b => b.Reviews)
                .HasForeignKey(r => r.BookId)
                .IsRequired(false)
                .OnDelete(DeleteBehavior.SetNull);

            // #190: a reader's report of a review. Deleting the review deletes its reports. The
            // reporter is Restrict: SQL Server allows one cascade path from AspNetUsers, which goes
            // through ReviewItems already (accounts are anonymised, never deleted). KeptById is a
            // plain column: it only records which admin kept the review.
            modelBuilder.Entity<ReviewReport>()
                .HasOne(r => r.Review)
                .WithMany()
                .HasForeignKey(r => r.ReviewId)
                .OnDelete(DeleteBehavior.Cascade);
            modelBuilder.Entity<ReviewReport>()
                .HasOne(r => r.Reporter)
                .WithMany()
                .HasForeignKey(r => r.ReporterId)
                .OnDelete(DeleteBehavior.Restrict);
            // Once per reader and review
            modelBuilder.Entity<ReviewReport>()
                .HasIndex(r => new { r.ReviewId, r.ReporterId })
                .IsUnique();
            modelBuilder.Entity<ReviewReport>()
                .Property(r => r.Details)
                .HasMaxLength(ReviewReport.DetailsMaxLength);
            modelBuilder.Entity<ReviewReport>()
                .Property(r => r.KeptById)
                .HasMaxLength(450);

            // #187: a work, its copies and its reviews. Works aren't deleted, so Restrict.
            modelBuilder.Entity<ReviewItem>()
                .HasOne(r => r.Work)
                .WithMany(w => w.Reviews)
                .HasForeignKey(r => r.WorkId)
                .OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<Book>()
                .HasOne(b => b.Work)
                .WithMany(w => w.Books)
                .HasForeignKey(b => b.WorkId)
                .OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<Work>()
                .HasIndex(w => new { w.NormalizedTitle, w.NormalizedAuthor })
                .IsUnique();


            // ReadingListItem: User (many entries per user)
            modelBuilder.Entity<ReadingListItem>()
                .HasOne(f => f.User)
                .WithMany(u => u.ReadingList)
                .HasForeignKey(f => f.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            // ReadingListItem: Book (many entries per book, but Book does not need navigation)
            modelBuilder.Entity<ReadingListItem>()
                .HasOne(f => f.Book)
                .WithMany()
                .HasForeignKey(f => f.BookId)
                .OnDelete(DeleteBehavior.Cascade);
            // ReservationItem relationships
            modelBuilder.Entity<ReservationItem>()
                .HasOne(r => r.User)
                .WithMany(u => u.ReservedBooks)
                .HasForeignKey(r => r.UserId)
                .OnDelete(DeleteBehavior.Restrict); // Prevent cascade delete

            modelBuilder.Entity<ReservationItem>()
                .HasOne(r => r.Book)
                .WithMany(b => b.Reservations)
                .HasForeignKey(r => r.BookId)
                .OnDelete(DeleteBehavior.Restrict); // Prevent cascade delete

            // CheckedOutItem relationships
            modelBuilder.Entity<CheckedOutItem>()
                .HasOne(c => c.User)
                .WithMany(u => u.CheckedOutBooks)
                .HasForeignKey(c => c.UserId)
                .OnDelete(DeleteBehavior.Restrict); // Prevent cascade delete

            modelBuilder.Entity<CheckedOutItem>()
                .HasOne(c => c.Book)
                .WithOne(b => b.CheckedOutBy)
                .HasForeignKey<CheckedOutItem>(c => c.BookId)
                .OnDelete(DeleteBehavior.Restrict); // Prevent cascade delete

            // #83: a member or a name, exactly one. Written so SQL Server and SQLite both accept it.
            modelBuilder.Entity<CheckedOutItem>().ToTable(t => t.HasCheckConstraint(
                "CK_CheckOutItems_UserOrName",
                "([UserId] IS NOT NULL AND [BorrowerName] IS NULL) OR ([UserId] IS NULL AND [BorrowerName] IS NOT NULL)"));

            // #83: Restrict, so deleting a user must deal with their books on purpose.
            // SetNull would move them into the shared library (OwnerId null = shared).
            modelBuilder.Entity<Book>()
                .HasOne(b => b.Owner)
                .WithMany(u => u.OwnBooks)
                .HasForeignKey(b => b.OwnerId)
                .OnDelete(DeleteBehavior.Restrict);

            // #136: a book's genres, one row each, deleted with the book
            modelBuilder.Entity<BookGenre>()
                .HasKey(g => new { g.BookId, g.Genre });
            modelBuilder.Entity<BookGenre>()
                .HasOne(g => g.Book)
                .WithMany(b => b.Genres)
                .HasForeignKey(g => g.BookId)
                .OnDelete(DeleteBehavior.Cascade);

            // StatusHistoryItem relationships
            modelBuilder.Entity<StatusHistoryItem>()
                .HasOne(sh => sh.Book)
                .WithMany(b => b.StatusHistory)
                .HasForeignKey(sh => sh.BookId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<StatusHistoryItem>()
                .HasOne(sh => sh.User)
                .WithMany(u => u.UserHistory)
                .HasForeignKey(sh => sh.UserId)
                .OnDelete(DeleteBehavior.Restrict);


            modelBuilder.Entity<NotificationItem>()
                .HasOne(n => n.User)
                .WithMany(u => u.Notifications)
                .HasForeignKey(n => n.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            // Deleting a book keeps its notifications and just clears the link (#91)
            modelBuilder.Entity<NotificationItem>()
                .HasOne(n => n.Book)
                .WithMany()
                .HasForeignKey(n => n.BookId)
                .OnDelete(DeleteBehavior.SetNull);

            // #144: the person a notification is about. Accounts are anonymised, not removed (#90),
            // so this stays; should a user row ever go, the notification keeps its text and loses the link.
            // NoAction, not SetNull: SQL Server allows only one cascading path from Users to this table.
            modelBuilder.Entity<NotificationItem>()
                .HasOne(n => n.RelatedUser)
                .WithMany()
                .HasForeignKey(n => n.RelatedUserId)
                .OnDelete(DeleteBehavior.NoAction);

            // #189: the user's choice for each notification type they changed in Settings
            modelBuilder.Entity<NotificationPreference>()
                .HasKey(p => new { p.UserId, p.Type });
            modelBuilder.Entity<NotificationPreference>()
                .HasOne(p => p.User)
                .WithMany()
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            // #85: a request is part of the book's history, so it goes with the book (Cascade).
            // The borrower is Restrict, as for friendships: accounts are dealt with on purpose.
            modelBuilder.Entity<BorrowRequest>()
                .HasOne(r => r.Book)
                .WithMany()
                .HasForeignKey(r => r.BookId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<BorrowRequest>()
                .HasOne(r => r.Borrower)
                .WithMany()
                .HasForeignKey(r => r.BorrowerId)
                .OnDelete(DeleteBehavior.Restrict);

            // One open request per friend and book; finished ones (Status <> 0) stay as the record
            modelBuilder.Entity<BorrowRequest>()
                .HasIndex(r => new { r.BookId, r.BorrowerId })
                .IsUnique()
                .HasFilter($"[Status] = {(int)BorrowRequestStatus.Requested}");

            // Lets "my requests" (the friend's side) find their rows
            modelBuilder.Entity<BorrowRequest>()
                .HasIndex(r => r.BorrowerId);

            // #137, #179: a reader's progress goes with the book (Cascade). The reader is Restrict, as for
            // requests: deleting an account removes their rows on purpose (AccountDeletionService).
            modelBuilder.Entity<ReadingProgress>()
                .HasOne(p => p.Book)
                .WithMany()
                .HasForeignKey(p => p.BookId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<ReadingProgress>()
                .HasOne(p => p.User)
                .WithMany()
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Restrict);

            // One row per reader and book
            modelBuilder.Entity<ReadingProgress>()
                .HasIndex(p => new { p.UserId, p.BookId })
                .IsUnique();

            // How far into an e-book is 0 to 1. Written so SQL Server and SQLite both accept it.
            modelBuilder.Entity<ReadingProgress>().ToTable(t => t.HasCheckConstraint(
                "CK_ReadingProgress_Fraction",
                "[Fraction] IS NULL OR ([Fraction] >= 0 AND [Fraction] <= 1)"));

            // #84: one row per pair of users. Both FKs are Restrict: SQL Server allows only one
            // cascade path from a table to AspNetUsers, and the user delete removes friendships
            // on purpose (from #78 on, accounts are anonymised, never deleted).
            modelBuilder.Entity<Friendship>()
                .HasOne(f => f.Requester)
                .WithMany()
                .HasForeignKey(f => f.RequesterId)
                .OnDelete(DeleteBehavior.Restrict);

            modelBuilder.Entity<Friendship>()
                .HasOne(f => f.Addressee)
                .WithMany()
                .HasForeignKey(f => f.AddresseeId)
                .OnDelete(DeleteBehavior.Restrict);

            // The same pair once. The reverse pair (Anna → me when me → Anna exists)
            // is blocked by FriendshipService, which accepts the existing request instead.
            modelBuilder.Entity<Friendship>()
                .HasIndex(f => new { f.RequesterId, f.AddresseeId })
                .IsUnique();

            // Lets "my friendships" find the rows where I'm the one who was asked
            modelBuilder.Entity<Friendship>()
                .HasIndex(f => f.AddresseeId);

            modelBuilder.Entity<Friendship>().ToTable(t => t.HasCheckConstraint(
                "CK_Friendships_NotWithYourself", "[RequesterId] <> [AddresseeId]"));

            modelBuilder.Entity<Friendship>()
                .Property(f => f.RequestedAt)
                .HasDefaultValueSql("GETUTCDATE()");

            modelBuilder.Entity<Book>()
                .Property(b => b.BookId)
                .ValueGeneratedOnAdd()
                .UseIdentityColumn(seed: 1001, increment: 1);

            // Set a default value for Language (so existing rows/DB will get Undefined (0) if none provided)
            modelBuilder.Entity<Book>()
                .Property(b => b.Language)
                .HasDefaultValue(LanguageEnums.Undefined);

            modelBuilder.Entity<Book>()
                .Property(b => b.DateAdded)
                .HasDefaultValueSql("GETUTCDATE()");

            modelBuilder.Entity<CheckedOutItem>()
                .Property(c => c.Id)
                .ValueGeneratedOnAdd()
                .UseIdentityColumn(seed: 1001, increment: 1);

            modelBuilder.Entity<ReservationItem>()
                .Property(r => r.Id)
                .ValueGeneratedOnAdd()
                .UseIdentityColumn(seed: 1001, increment: 1);

            modelBuilder.Entity<StatusHistoryItem>()
                .Property(sh => sh.StatusHistoryItemId)
                .ValueGeneratedOnAdd()
                .UseIdentityColumn(seed: 1001, increment: 1);

            modelBuilder.Entity<ReviewItem>()
                .Property(r => r.Id)
                .ValueGeneratedOnAdd()
                .UseIdentityColumn(seed: 1001, increment: 1);

            modelBuilder.Entity<Work>()
                .Property(w => w.WorkId)
                .ValueGeneratedOnAdd()
                .UseIdentityColumn(seed: 1001, increment: 1);

            modelBuilder.Entity<ReadingListItem>()
                .Property(r => r.Id)
                .ValueGeneratedOnAdd()
                .UseIdentityColumn(seed: 1001, increment: 1);


            // #83: only the shared library's e-book is seeded here. Physical books have an owner,
            // so they come from DatabaseSeeder with its users (the 1001-1003 physical books were removed).
            modelBuilder.Entity<Book>().HasData(
                new Book
                {
                    BookId = 1004,
                    Title = "Howl's Moving Castle",
                    Author = "Diana Wynne Jones",
                    PublicationYear = 1986,
                    BookDescription = "Sophie is turned into an old woman by a witch's curse and seeks help from the wizard Howl in his moving castle.",
                    BookType = BookTypeEnums.EBook,
                    BookStatus = BookStatusEnum.Available,
                    Language = LanguageEnums.English,
                    DateAdded = new DateTime(2025, 5, 15, 0, 0, 0, DateTimeKind.Utc),
                    WorkId = 1001,
                }

            );
            // Seeded data doesn't go through SaveChanges, so the seeded book's work is seeded too (#187)
            modelBuilder.Entity<Work>().HasData(new
            {
                WorkId = 1001,
                Title = "Howl's Moving Castle",
                Author = "Diana Wynne Jones",
                NormalizedTitle = "howl's moving castle",
                NormalizedAuthor = "diana wynne jones",
            });
            modelBuilder.Entity<BookGenre>().HasData(
                new BookGenre { BookId = 1004, Genre = GenreEnums.Fantasy });

            modelBuilder.Entity<StatusHistoryItem>().HasData(
                new StatusHistoryItem
                {
                    StatusHistoryItemId = 1004,
                    BookId = 1004,
                    BookStatus = BookStatusEnum.Added,
                    Timestamp = new DateTime(2025, 5, 11, 0, 0, 0, DateTimeKind.Utc),
                    Notes = "Initial added status"
                }
            );


        }
    }
}