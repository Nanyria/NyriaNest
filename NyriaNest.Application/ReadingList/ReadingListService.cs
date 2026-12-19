using AutoMapper;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.ReadingList;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Reading;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;

namespace NyriaNest.Application.ReadingList
{
    public interface IReadingListService
    {
        Task<APIResponse<List<ReadingListItemDto>>> GetReadingListAsync(string userId);
        Task<APIResponse<ReadingListItemDto>> AddToReadingListAsync(string userId, int bookId);
        Task<APIResponse<ReadingListItemDto>> RemoveFromReadingListAsync(string userId, int bookId);
    }

    /// <summary>
    /// The user's reading list (ReadingListItems, in the FavoriteItems table): list, add and remove books.
    /// Moved out of UserActionsService unchanged (#116).
    /// #64: an empty list is an empty 200; a book I'm reading or have read can't be taken off (409),
    /// only a To read one (ReadingProgressService puts started and finished books on the list).
    /// </summary>
    public class ReadingListService : IReadingListService
    {
        private readonly IUserRepo _userRepo;
        private readonly IBookRepo _bookRepo;
        private readonly IAppDbContext _dbContext;
        private readonly IMapper _mapper;
        private readonly IReadingProgressService _readingProgress;

        public ReadingListService(IUserRepo userRepo, IBookRepo bookRepo, IAppDbContext dbContext, IMapper mapper,
            IReadingProgressService readingProgress)
        {
            _userRepo = userRepo;
            _bookRepo = bookRepo;
            _dbContext = dbContext;
            _mapper = mapper;
            _readingProgress = readingProgress;
        }

        public async Task<APIResponse<List<ReadingListItemDto>>> GetReadingListAsync(string userId)
        {
            var response = new APIResponse<List<ReadingListItemDto>>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var user = await _userRepo.GetByIdAsync<User>(userId);
            if (user == null)
            {
                response.ErrorMessages.Add("User not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }
            var favoriteDtos = _mapper.Map<List<ReadingListItemDto>>(user.ReadingList ?? []);
            // #137, #179, #64: my state, how far I've come and when I last read each book
            var mine = await _readingProgress.GetMineAsync(userId);
            foreach (var item in favoriteDtos)
            {
                var reading = mine.GetValueOrDefault(item.BookId);
                (item.ReadingState, item.ReadingFraction) = reading;
                item.LastReadAt = reading.UpdatedAt;
            }
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            response.Result = favoriteDtos;
            return response;
        }
        public async Task<APIResponse<ReadingListItemDto>> AddToReadingListAsync(string userId, int bookId)
        {
            var response = new APIResponse<ReadingListItemDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            var user = await _userRepo.GetByIdAsync<User>(userId);
            // A book you can't see looks missing (#83)
            var book = await _bookRepo.GetVisibleByIdAsync(bookId, userId);

            if (user == null || book == null)
            {
                response.ErrorMessages.Add("User or Book not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }

            // Prevent duplicates
            if (user.ReadingList.Any(f => f.BookId == bookId))
            {
                response.ErrorMessages.Add("Book already in favorites.");
                response.StatusCode = HttpStatusCode.Conflict;
                return response;
            }

            var newFavorite = new ReadingListItem
            {
                BookId = book.BookId,
                UserId = user.Id,
                CreatedAt = DateTime.UtcNow
            };

            _dbContext.ReadingListItems.Add(newFavorite);
            user.ReadingList.Add(newFavorite);
            await _dbContext.SaveChangesAsync();

            var resultDto = _mapper.Map<ReadingListItemDto>(newFavorite);
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.Created;
            response.Result = resultDto;
            return response;
        }
        public async Task<APIResponse<ReadingListItemDto>> RemoveFromReadingListAsync(string userId, int bookId)
        {
            var response = new APIResponse<ReadingListItemDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            var favorite = await _dbContext.ReadingListItems
                .FirstOrDefaultAsync(f => f.UserId == userId && f.BookId == bookId);

            if (favorite == null)
            {
                response.ErrorMessages.Add("Favorite item not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }

            // #64: a book I'm reading or have read stays on my list
            var started = await _dbContext.ReadingProgress.AnyAsync(p => p.UserId == userId && p.BookId == bookId
                && (p.State == ReadingState.Reading || p.State == ReadingState.Read));
            if (started)
            {
                response.ErrorMessages.Add("A book you're reading or have read stays on your reading list. Set it to To read to take it off.");
                response.StatusCode = HttpStatusCode.Conflict;
                return response;
            }

            _dbContext.ReadingListItems.Remove(favorite);
            await _dbContext.SaveChangesAsync();

            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            response.Result = _mapper.Map<ReadingListItemDto>(favorite);
            return response;
        }
    }
}
