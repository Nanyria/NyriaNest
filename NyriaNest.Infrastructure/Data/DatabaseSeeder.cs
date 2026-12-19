using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Infrastructure.Data
{
    public static class DatabaseSeeder
    {
        public static async Task SeedRolesAndAdminAsync(IServiceProvider serviceProvider)
        {
            var roleManager = serviceProvider.GetRequiredService<RoleManager<IdentityRole>>();
            var userManager = serviceProvider.GetRequiredService<UserManager<User>>();
            var config = serviceProvider.GetRequiredService<IConfiguration>();
            var logger = serviceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("Seeding");

            var roles = Roles.AllRoles;
            foreach (var role in roles)
            {
                if (!await roleManager.RoleExistsAsync(role))
                    await roleManager.CreateAsync(new IdentityRole(role));
            }

            var superAdminEmail = config["SeedAdmin:Email"];
            var superAdminPassword = config["SeedAdmin:Password"];

            if (string.IsNullOrWhiteSpace(superAdminEmail) || string.IsNullOrWhiteSpace(superAdminPassword))
            {
                logger.LogWarning("SeedAdmin:Email or SeedAdmin:Password is not configured. Skipping SuperAdmin seeding.");
                return;
            }

            var superAdminUser = await userManager.FindByEmailAsync(superAdminEmail);
            if (superAdminUser == null)
            {
                superAdminUser = new User
                {
                    UserName = "Nanyria",
                    Email = superAdminEmail,
                    FirstName = "Nathalee",
                    LastName = "Wilund",
                    EmailConfirmed = true,
                    Role = Roles.SuperAdmin
                };
                var createResult = await userManager.CreateAsync(superAdminUser, superAdminPassword);
                if (!createResult.Succeeded)
                {
                    var errors = string.Join(", ", createResult.Errors.Select(e => e.Description));
                    throw new Exception($"Failed to create SuperAdmin user: {errors}");
                }
                await userManager.AddToRoleAsync(superAdminUser, Roles.SuperAdmin);
            }
        }
        public static async Task AssignUserRoleToUsersWithoutRoleAsync(IServiceProvider serviceProvider)
        {
            var userManager = serviceProvider.GetRequiredService<UserManager<User>>();
            var users = userManager.Users.ToList();

            foreach (var user in users)
            {
                var roles = await userManager.GetRolesAsync(user);
                if (roles == null || roles.Count == 0)
                {
                    await userManager.AddToRoleAsync(user, Roles.User);
                }

                // Only save when the Role column is out of date. This runs at every
                // startup, and saving gives the user a new ConcurrencyStamp (#60).
                var role = roles != null && roles.Count > 0 ? roles[0] : Roles.User;
                if (user.Role != role)
                {
                    user.Role = role;
                    await userManager.UpdateAsync(user);
                }
            }
        }

        // ---- Demo data (#83) ----

        private sealed record DemoBook(string Title, string Author, int Year, GenreEnums Genre, BookTypeEnums Type,
            LanguageEnums Language = LanguageEnums.English, string? LentTo = null);

        private sealed record DemoUser(string UserName, string FirstName, string LastName, DemoBook[] Books);

        // Each demo user's own shelf: physical books only (ADR 0004). One book is lent to a name.
        private static readonly DemoUser[] DemoUsers =
        [
            new("alma.reads", "Alma", "Berg",
            [
                new("The Hobbit", "J.R.R. Tolkien", 1937, GenreEnums.Fantasy, BookTypeEnums.Hardcover),
                new("Rebecca", "Daphne du Maurier", 1938, GenreEnums.Mystery, BookTypeEnums.Paperback),
                new("The Night Circus", "Erin Morgenstern", 2011, GenreEnums.Fantasy, BookTypeEnums.Paperback,
                    LentTo: "Ruth (neighbour)"),
            ]),
            new("boris.books", "Boris", "Lind",
            [
                new("Dune", "Frank Herbert", 1965, GenreEnums.ScienceFiction, BookTypeEnums.Paperback),
                new("The Name of the Wind", "Patrick Rothfuss", 2007, GenreEnums.Fantasy, BookTypeEnums.Hardcover),
            ]),
            new("cleo.shelf", "Cleo", "Hart",
            [
                new("Pippi Långstrump", "Astrid Lindgren", 1945, GenreEnums.Children, BookTypeEnums.Hardcover, LanguageEnums.Swedish),
                new("Anne of Green Gables", "L.M. Montgomery", 1908, GenreEnums.Children, BookTypeEnums.Paperback),
            ]),
        ];

        // The shared library: public-domain e-books, metadata only (no EPUB file yet).
        private static readonly DemoBook[] SharedEbooks =
        [
            new("Pride and Prejudice", "Jane Austen", 1813, GenreEnums.Romance, BookTypeEnums.EBook),
            new("Frankenstein", "Mary Shelley", 1818, GenreEnums.Horror, BookTypeEnums.EBook),
            new("Alice's Adventures in Wonderland", "Lewis Carroll", 1865, GenreEnums.Children, BookTypeEnums.EBook),
            new("Jane Eyre", "Charlotte Brontë", 1847, GenreEnums.Romance, BookTypeEnums.EBook),
            new("Dracula", "Bram Stoker", 1897, GenreEnums.Horror, BookTypeEnums.EBook),
            new("The Adventures of Sherlock Holmes", "Arthur Conan Doyle", 1892, GenreEnums.Mystery, BookTypeEnums.EBook),
        ];

        private sealed record DemoReview(string UserName, string Title, int Rating, string? Header, string? Text, int DaysAgo);

        // #194: reviews of the shared library's e-books (everyone can get them, so they show on
        // Discover > Reviews for every other user). Each demo user has 7 with words, so the other two
        // see 14 of them, two pages of 10; two older reads are stars only; Frankenstein has one
        // reviewer fewer, so Most reviewed has an order.
        // Ratings are half stars, 1-10.
        private static readonly DemoReview[] DemoReviews =
        [
            new("alma.reads", "Howl's Moving Castle", 9, "Pure comfort reading",
                "Sophie is grumpy and wonderful, and Howl is the most dramatic wizard I have ever met. The last third gets a little tangled, but I smiled through all of it.", 2),
            new("alma.reads", "Pride and Prejudice", 10, "Better every time",
                "I keep finding new jokes in it. Mr Collins's proposal made me laugh out loud on the bus, and the letter after Hunsford still gets me. Elizabeth is sharp without ever being cruel, and the slow turn in how she sees Darcy is done so quietly that you only notice it when it has already happened. Worth reading for the dialogue alone.", 6),
            new("alma.reads", "Pride and Prejudice", 8, null, null, 400),
            new("alma.reads", "Frankenstein", 7, "Not the monster I expected",
                "The creature is so much more eloquent than in the films. Victor is exhausting, though: he faints every time something goes wrong.", 12),
            new("alma.reads", "Alice's Adventures in Wonderland", 8, "Nonsense in the best way",
                "Read it aloud to my niece. The Mad Tea-Party works even better spoken than on the page.", 20),
            new("boris.books", "Howl's Moving Castle", 8, "A castle with legs",
                "Funny and warm. The fire demon steals every scene he is in.", 1),
            new("boris.books", "Pride and Prejudice", 5, "Not really my thing",
                "Well written, and I see why people love it, but four hundred pages of who will marry whom is a lot for me.", 9),
            new("boris.books", "Frankenstein", 10, "Still the best science fiction",
                "Two hundred years old and still asking the right questions: what do you owe the things you make? The frame of letters from the Arctic is brilliant, and the creature's chapters in the middle are the heart of the book. Read it in two evenings and kept thinking about it for a week.", 4),
            new("boris.books", "Alice's Adventures in Wonderland", 6, "Fun, but thin",
                "Lovely wordplay, but it is a string of scenes more than a story.", 30),
            new("boris.books", "Alice's Adventures in Wonderland", 7, null, null, 700),
            new("cleo.shelf", "Howl's Moving Castle", 10, "My favourite book, again",
                "Fifth time reading it and it still feels like coming home. The ending clicks into place every single time.", 3),
            new("cleo.shelf", "Howl's Moving Castle", 9, "First read, years ago",
                "Picked it up because of the film and found something stranger and better.", 900),
            new("cleo.shelf", "Pride and Prejudice", 7, "Witty and slow",
                "The middle drags a little, but the last hundred pages fly.", 15),
            new("cleo.shelf", "Alice's Adventures in Wonderland", 9, "Read it in one sitting",
                "Short, odd and full of lines I already knew without knowing where they came from.", 8),
            new("alma.reads", "Jane Eyre", 9, "Reader, I loved it",
                "Jane is stubborn and honest in a way that still feels modern. The Lowood chapters are hard to read, and the house at Thornfield is properly eerie. I could have done with fewer pages of St John at the end, but the last chapters make up for it.", 5),
            new("alma.reads", "Dracula", 6, "Spooky, then slow",
                "The opening at the castle is wonderful. Once everyone is in England it turns into a lot of letters about train times.", 25),
            new("alma.reads", "The Adventures of Sherlock Holmes", 8, "Perfect for short evenings",
                "One story a night before bed. A Scandal in Bohemia is still the best of them.", 11),
            new("boris.books", "Jane Eyre", 7, "More gothic than I expected",
                "I thought it would be a quiet love story. It has a fire, a madwoman in the attic and a lot of weather.", 14),
            new("boris.books", "Dracula", 9, "The original and still creepy",
                "Told through diaries and letters, so you always know a little less than you want to. Lucy's chapters gave me real chills.", 2),
            new("boris.books", "The Adventures of Sherlock Holmes", 10, "Holmes at his best",
                "Twelve stories and hardly a weak one among them. The Red-Headed League made me laugh, and The Speckled Band is properly tense. Watson is a better narrator than he gets credit for: he notices people, not clues, and that is what makes Holmes shine.", 7),
            new("cleo.shelf", "Jane Eyre", 10, "A favourite for life",
                "Read it at fifteen and again now, and it hit even harder the second time.", 4),
            new("cleo.shelf", "Dracula", 5, "Not for me",
                "I wanted more of the count and less of the vampire hunters planning things.", 18),
            new("cleo.shelf", "The Adventures of Sherlock Holmes", 7, "Clever little puzzles",
                "Fun to read one at a time. Some of the solutions feel like cheating, but Holmes is great company.", 10),
        ];

        /// <summary>
        /// Fills a development database with demo users who own physical books (one lent to a name),
        /// friendships and a friend request between them (#84, #194), a few shared-library e-books, and
        /// the demo users' reviews of those e-books (#194).
        /// Startup runs it only when SeedDemoData:Enabled is true.
        /// Safe to run again: users, friendships and shared e-books that already exist are skipped.
        /// </summary>
        public static async Task SeedDemoDataAsync(IServiceProvider serviceProvider)
        {
            var userManager = serviceProvider.GetRequiredService<UserManager<User>>();
            var db = serviceProvider.GetRequiredService<AppDbContext>();
            var config = serviceProvider.GetRequiredService<IConfiguration>();
            var logger = serviceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("Seeding");

            var password = config["SeedDemoData:Password"];
            if (string.IsNullOrWhiteSpace(password))
            {
                logger.LogWarning("SeedDemoData:Password is not configured. Skipping demo data.");
                return;
            }

            foreach (var demoUser in DemoUsers)
            {
                if (await userManager.FindByNameAsync(demoUser.UserName) != null)
                    continue;

                var user = new User
                {
                    UserName = demoUser.UserName,
                    Email = $"{demoUser.UserName}@example.com",
                    FirstName = demoUser.FirstName,
                    LastName = demoUser.LastName,
                    EmailConfirmed = true,
                    Role = Roles.User
                };
                var createResult = await userManager.CreateAsync(user, password);
                if (!createResult.Succeeded)
                {
                    var errors = string.Join(", ", createResult.Errors.Select(e => e.Description));
                    throw new Exception($"Failed to create demo user {demoUser.UserName}: {errors}");
                }
                await userManager.AddToRoleAsync(user, Roles.User);

                foreach (var demoBook in demoUser.Books)
                    AddOwnBook(db, user, demoBook);

                await db.SaveChangesAsync();
                logger.LogInformation("Seeded demo user {UserName} with {Count} books.", demoUser.UserName, demoUser.Books.Length);
            }

            await SeedFriendshipsAsync(db, logger);

            foreach (var demoBook in SharedEbooks)
            {
                if (await db.Books.AnyAsync(b => b.OwnerId == null && b.Title == demoBook.Title))
                    continue;

                var book = NewBook(demoBook, ownerId: null);
                db.Books.Add(book);
                db.StatusHistoryItems.Add(new StatusHistoryItem { Book = book, BookStatus = BookStatusEnum.Added, Notes = "Added by the demo seeder" });
            }
            await db.SaveChangesAsync();

            await SeedReviewsAsync(db, logger);
        }

        /// <summary>
        /// #194: the demo users' reviews of the shared e-books. A review that is already there (same
        /// user, work, stars and heading) is skipped, so running again adds nothing, and a database
        /// seeded before this gets them on the next start.
        /// </summary>
        private static async Task SeedReviewsAsync(AppDbContext db, ILogger logger)
        {
            var userNames = DemoUsers.Select(u => u.UserName).ToList();
            var userIds = await db.Users
                .Where(u => userNames.Contains(u.UserName!))
                .ToDictionaryAsync(u => u.UserName!, u => u.Id);

            var titles = DemoReviews.Select(r => r.Title).Distinct().ToList();
            var copies = (await db.Books
                    .Where(b => b.OwnerId == null && titles.Contains(b.Title))
                    .Select(b => new { b.Title, b.BookId, b.WorkId })
                    .ToListAsync())
                .GroupBy(b => b.Title)
                .ToDictionary(g => g.Key, g => g.OrderBy(b => b.BookId).First());

            var added = 0;
            foreach (var review in DemoReviews)
            {
                if (!userIds.TryGetValue(review.UserName, out var userId) || !copies.TryGetValue(review.Title, out var copy))
                    continue;
                if (await db.ReviewItems.AnyAsync(r => r.UserId == userId && r.WorkId == copy.WorkId
                        && r.Rating == review.Rating && r.ReviewHeader == review.Header))
                    continue;

                db.ReviewItems.Add(new ReviewItem
                {
                    UserId = userId,
                    WorkId = copy.WorkId,
                    BookId = copy.BookId,
                    Rating = review.Rating,
                    ReviewHeader = review.Header,
                    ReviewText = review.Text,
                    CreatedAt = DateTime.UtcNow.AddDays(-review.DaysAgo),
                });
                added++;
            }
            await db.SaveChangesAsync();
            if (added > 0)
                logger.LogInformation("Seeded {Count} demo reviews.", added);
        }

        /// <summary>
        /// #84: alma and boris are friends, and alma shares her physical library with boris but not
        /// the other way round (sharing is per direction). #194: cleo and alma are friends too, sharing
        /// nothing; cleo has asked boris and is waiting.
        /// A pair that already has a row is skipped, so running again adds nothing (cleo's old pending
        /// request to alma is accepted instead).
        /// </summary>
        private static async Task SeedFriendshipsAsync(AppDbContext db, ILogger logger)
        {
            var ids = await db.Users
                .Where(u => u.UserName == "alma.reads" || u.UserName == "boris.books" || u.UserName == "cleo.shelf")
                .ToDictionaryAsync(u => u.UserName!, u => u.Id);
            if (ids.Count < 3)
                return;

            var alma = ids["alma.reads"];
            var boris = ids["boris.books"];
            var cleo = ids["cleo.shelf"];

            if (!await HasRowAsync(db, alma, boris))
            {
                db.Friendships.Add(new Friendship
                {
                    RequesterId = alma,
                    AddresseeId = boris,
                    Status = FriendshipStatus.Accepted,
                    RequestedAt = DateTime.UtcNow.AddDays(-14),
                    AcceptedAt = DateTime.UtcNow.AddDays(-13),
                    RequesterSharesPhysicalLibrary = true,
                });
                logger.LogInformation("Seeded the friendship alma.reads - boris.books.");
            }

            // #194: cleo and alma are friends too, sharing nothing, so alma has two friends for
            // "From friends". Seeded before, this was a pending request: accept it.
            var cleoAndAlma = await db.Friendships.FirstOrDefaultAsync(f =>
                (f.RequesterId == cleo && f.AddresseeId == alma) || (f.RequesterId == alma && f.AddresseeId == cleo));
            if (cleoAndAlma is null)
            {
                db.Friendships.Add(new Friendship
                {
                    RequesterId = cleo,
                    AddresseeId = alma,
                    Status = FriendshipStatus.Accepted,
                    RequestedAt = DateTime.UtcNow.AddDays(-10),
                    AcceptedAt = DateTime.UtcNow.AddDays(-9),
                });
                logger.LogInformation("Seeded the friendship cleo.shelf - alma.reads.");
            }
            else if (cleoAndAlma.Status == FriendshipStatus.Pending)
            {
                cleoAndAlma.Status = FriendshipStatus.Accepted;
                cleoAndAlma.AcceptedAt = DateTime.UtcNow;
                logger.LogInformation("Accepted the demo request from cleo.shelf to alma.reads.");
            }

            if (!await HasRowAsync(db, cleo, boris))
            {
                db.Friendships.Add(new Friendship
                {
                    RequesterId = cleo,
                    AddresseeId = boris,
                    Status = FriendshipStatus.Pending,
                    RequestedAt = DateTime.UtcNow.AddDays(-1),
                });
                logger.LogInformation("Seeded a friend request from cleo.shelf to boris.books.");
            }

            await db.SaveChangesAsync();
        }

        private static Task<bool> HasRowAsync(AppDbContext db, string a, string b) =>
            db.Friendships.AnyAsync(f => (f.RequesterId == a && f.AddresseeId == b) || (f.RequesterId == b && f.AddresseeId == a));

        private static void AddOwnBook(AppDbContext db, User owner, DemoBook demoBook)
        {
            var now = DateTime.UtcNow;
            var book = NewBook(demoBook, owner.Id);
            db.Books.Add(book);
            db.StatusHistoryItems.Add(new StatusHistoryItem
            {
                Book = book,
                UserId = owner.Id,
                BookStatus = BookStatusEnum.Added,
                Timestamp = now.AddDays(-30),
                Notes = "Added by the demo seeder"
            });

            if (demoBook.LentTo is null)
                return;

            // Lent two weeks ago, due a month after that (the default, #133). Mirrors what a lend sets on the book.
            var lentAt = now.AddDays(-14);
            var loan = new CheckedOutItem
            {
                Book = book,
                BorrowerName = demoBook.LentTo,
                CheckOutDate = lentAt,
                ReturnDate = lentAt.AddMonths(1),
            };
            db.CheckOutItems.Add(loan);
            book.BookStatus = BookStatusEnum.CheckedOut;
            book.AvailabilityDate = loan.ReturnDate;
            db.StatusHistoryItems.Add(new StatusHistoryItem
            {
                Book = book,
                UserId = owner.Id,
                BookStatus = BookStatusEnum.CheckedOut,
                Timestamp = loan.CheckOutDate,
                Notes = $"Lent to {demoBook.LentTo}"
            });
        }

        private static Book NewBook(DemoBook demoBook, string? ownerId) => new()
        {
            Title = demoBook.Title,
            Author = demoBook.Author,
            PublicationYear = demoBook.Year,
            Genres = [new BookGenre { Genre = demoBook.Genre }],
            BookType = demoBook.Type,
            Language = demoBook.Language,
            BookStatus = BookStatusEnum.Available,
            OwnerId = ownerId,
        };
    }

}
