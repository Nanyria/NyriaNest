using AutoMapper;
using NyriaNest.Application.DTOs.ReadingList;
using NyriaNest.Application.DTOs.Reviews;
using NyriaNest.Application.DTOs.Books;
using NyriaNest.Application.DTOs.History;
using NyriaNest.Application.DTOs.Users;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Rules;

namespace NyriaNest.Application.Mapping
{
    public class MappingConfig : Profile
    {
        public MappingConfig()
        {
            CreateMap<User, UserDto>()
                .ForMember(dest => dest.UserId, opt => opt.MapFrom(src => src.Id))
                // The JSON keeps readList, which the app reads
                .ForMember(dest => dest.ReadList, opt => opt.MapFrom(src => src.ReadingList));

            CreateMap<UserDto, User>()
                .ForMember(dest => dest.Id, opt => opt.MapFrom(src => src.UserId))
                .ForMember(dest => dest.CheckedOutBooks, opt => opt.Ignore())
                .ForMember(dest => dest.ReservedBooks, opt => opt.Ignore())
                .ForMember(dest => dest.UserHistory, opt => opt.Ignore())
                .ForMember(dest => dest.ReadingList, opt => opt.Ignore())
                .ForMember(dest => dest.Reviews, opt => opt.Ignore())
                .ForMember(dest => dest.Notifications, opt => opt.Ignore());

            CreateMap<Book, SlimBookDto>()
                .ForMember(dest => dest.Genres, opt => opt.MapFrom(src => src.Genres.Select(g => g.Genre).OrderBy(g => g)));
            CreateMap<SlimBookDto, Book>()
                .ForMember(dest => dest.Genres, opt => opt.Ignore()) // BookService sets them (#136)
                .ForMember(dest => dest.BookId, opt => opt.Ignore())
                .ForMember(dest => dest.StatusHistory, opt => opt.Ignore())
                .ForMember(dest => dest.Reservations, opt => opt.Ignore())
                .ForMember(dest => dest.CheckedOutBy, opt => opt.Ignore())
                .ForMember(dest => dest.Reviews, opt => opt.Ignore());

            CreateMap<User, CreateUserDto>();
            CreateMap<CreateUserDto, User>();


            CreateMap<UpdateUserAsAdminDto, User>()
                            .ForAllMembers(opts => opts.Condition((src, dest, srcMember) => srcMember != null));

            CreateMap<User, UpdateUserDto>();
            CreateMap<UpdateUserDto, User>()
                .ForAllMembers(opts => opts.Condition((src, dest, srcMember) => srcMember != null));

            CreateMap<CreateAdminUserDto, User>().ReverseMap();

            CreateMap<StatusHistoryItem, StatusHistoryItemDto>().ReverseMap();
            CreateMap<ReservationItem, ReservationItemDto>()
                .ForMember(dest => dest.Book, opt => opt.MapFrom(src => src.Book))
                .ForMember(dest => dest.OwnerUserName, opt => opt.MapFrom(src => src.Book.Owner == null ? null : src.Book.Owner.UserName))
                .ForMember(dest => dest.QueuePosition, opt => opt.Ignore()) // set by ReservationService
                .ForMember(dest => dest.ExpectedBackDate, opt => opt.MapFrom(src => src.Book.CheckedOutBy == null ? (DateTime?)null : src.Book.CheckedOutBy.ReturnDate))
                .ReverseMap()
                .ForMember(dest => dest.User, opt => opt.Ignore());
            CreateMap<CheckedOutItem, CheckedOutItemDto>()
                .ForMember(dest => dest.Book, opt => opt.MapFrom(src => src.Book))
                .ForMember(dest => dest.OwnerUserName, opt => opt.MapFrom(src => src.Book.Owner == null ? null : src.Book.Owner.UserName))
                .ReverseMap()
                .ForMember(dest => dest.User, opt => opt.Ignore());

            CreateMap<ReviewItem, ReviewItemDto>()
                .ForMember(dest => dest.Book, opt => opt.MapFrom(src => src.Book))
                .ForMember(dest => dest.RatingItem, opt => opt.MapFrom(src => src.RatingItem))
                .ReverseMap()
                .ForMember(dest => dest.User, opt => opt.Ignore())
                .ForMember(dest => dest.Book, opt => opt.Ignore())
                .ForMember(dest => dest.RatingItem, opt => opt.Ignore());

            // ReviewItem <-> CreateReviewItemDto (if you use this for creation)
            CreateMap<ReviewItem, CreateReviewItemDto>()
                .ForMember(dest => dest.RatingItem, opt => opt.MapFrom(src => src.RatingItem))
                .ReverseMap()
                .ForMember(dest => dest.User, opt => opt.Ignore())
                .ForMember(dest => dest.Book, opt => opt.Ignore())
                .ForMember(dest => dest.RatingItem, opt => opt.Ignore());
            CreateMap<ReviewItem, BookReviewDto>()
                .ForMember(dest => dest.RatingItem, opt => opt.MapFrom(src => src.RatingItem))
                .ForMember(dest => dest.UserName, opt => opt.MapFrom(src => DeletedUsers.NameOf(src.User))) // "Deleted user" for a deleted account's rating (#90)
                .ReverseMap()
                .ForMember(dest => dest.User, opt => opt.Ignore())
                .ForMember(dest => dest.Book, opt => opt.Ignore())
                .ForMember(dest => dest.RatingItem, opt => opt.Ignore());
            // RatingItem <-> RatingItemDto
            CreateMap<RatingItem, RatingItemDto>().ReverseMap();
            CreateMap<CreateRatingItemDto, RatingItem>().ReverseMap();
            // ReadingListItem <-> ReadingListItemDto
            CreateMap<ReadingListItem, ReadingListItemDto>().ReverseMap();

        }
    }
}
