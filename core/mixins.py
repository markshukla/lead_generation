from rest_framework.settings import api_settings
import os
import uuid
from django.utils import timezone
from django.db import models
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, NotFound



class PublicAPIMixin:
    permission_classes = []
    authentication_classes = []


class AuthenticatedOrAnonymousAPIMixin:
    permission_classes = []
    authentication_classes = api_settings.DEFAULT_AUTHENTICATION_CLASSES


class CustomFileField(models.FileField):

    def generate_filename(self, instance, filename):
        """
        Generate a unique filename to prevent conflicts.
        """
        # Get the file extension
        ext = os.path.splitext(filename)[1]
        
        # Generate a unique name using timestamp and UUID
        timestamp = timezone.now().strftime("%Y%m%d_%H%M%S")
        unique_id = str(uuid.uuid4())[:8]
        
        # Use upload_to if specified, otherwise fall back to model name
        if self.upload_to:
            folder = self.upload_to
        else:
            folder = f"{instance.__class__.__name__.lower()}_files"
        
        # Create unique filename
        unique_filename = f"{os.path.splitext(filename)[0]}_{timestamp}{os.path.splitext(filename)[1]}"
        return os.path.join(folder, unique_filename)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)

    def get_prep_value(self, value):
        if value is None:
            return value
        return str(value)


class CommentSerializerMixin:
    """
    Reusable mixin for comment serializers across different modules.
    Follows DRY principles and provides consistent comment functionality.
    """
    
    def get_comment_serializer_fields(self, model_name):
        """
        Returns the standard fields for a comment serializer.
        
        Args:
            model_name (str): The name of the model (e.g., 'blog', 'video', 'podcast')
            
        Returns:
            list: List of field names for the comment serializer
        """
        return [
            "id", f"{model_name}", "user", "text", "user_email", "first_name", 
            "last_name", f"{model_name}_title", "created_at", "updated_at"
        ]
    
    def get_comment_read_only_fields(self, model_name):
        """
        Returns the read-only fields for a comment serializer.
        
        Args:
            model_name (str): The name of the model (e.g., 'blog', 'video', 'podcast')
            
        Returns:
            list: List of read-only field names
        """
        return [
            "id", "user_email", "first_name", "last_name", 
            f"{model_name}_title", "created_at", "updated_at"
        ]
    
    def validate_comment_text(self, value):
        """
        Standard validation for comment text across all modules.
        
        Args:
            value (str): The comment text to validate
            
        Returns:
            str: The cleaned comment text
            
        Raises:
            serializers.ValidationError: If the text is empty or invalid
        """
        if not value or not value.strip():
            raise serializers.ValidationError("Comment text cannot be empty")
        return value.strip()


class LikeSerializerMixin:
    """
    Reusable mixin for like serializers across different modules.
    Follows DRY principles and provides consistent like functionality.
    """
    
    def get_like_serializer_fields(self, model_name):
        """
        Returns the standard fields for a like serializer.
        
        Args:
            model_name (str): The name of the model (e.g., 'blog', 'video', 'podcast')
            
        Returns:
            list: List of field names for the like serializer
        """
        return ["id", model_name, "user", "user_email", f"{model_name}_title", "created_at"]
    
    def get_like_read_only_fields(self, model_name):
        """
        Returns the read-only fields for a like serializer.
        
        Args:
            model_name (str): The name of the model (e.g., 'blog', 'video', 'podcast')
            
        Returns:
            list: List of read-only field names
        """
        return ["id", "user", "user_email", f"{model_name}_title", "created_at"]


class ContentSerializerMixin:
    """
    Reusable mixin for content serializers (blog, video, podcast, ideation).
    Provides common functionality for content-related serializers.
    """
    
    def get_content_list_fields(self, model_name):
        """
        Returns the standard fields for a content list serializer.
        
        Args:
            model_name (str): The name of the model (e.g., 'blog', 'video', 'podcast')
            
        Returns:
            list: List of field names for the content list serializer
        """
        return [
            "id", "title", "subtitle", "description", "category", "tags", 
            "thumbnail_url", "visibility", "created_at", "updated_at", 
            "user_email", "likes_count", "dislikes_count", "comments_count"
        ]
    
    def get_content_retrieve_fields(self, model_name):
        """
        Returns the standard fields for a content retrieve serializer.
        
        Args:
            model_name (str): The name of the model (e.g., 'blog', 'video', 'podcast')
            
        Returns:
            list: List of field names for the content retrieve serializer
        """
        return [
            "id", "title", "subtitle", "description", "content", "author_name", 
            "publication_name", "category", "tags", "links", "thumbnail_url", 
            f"{model_name}_media", "visibility", "created_at", "updated_at", 
            "user_email", "likes_count", "dislikes_count", "comments_count", 
            "is_liked_by_user", "is_disliked_by_user"
        ]
    
    def get_thumbnail_url(self, obj):
        """
        Standard method to get thumbnail URL for content objects.
        
        Args:
            obj: The content object (blog, video, podcast, ideation)
            
        Returns:
            str: The absolute URL of the thumbnail, or None if not available
        """
        request = self.context.get("request")
        if obj.thumbnail and hasattr(obj.thumbnail, "url"):
            return request.build_absolute_uri(obj.thumbnail.url)
        return None
    
    def get_likes_count(self, obj):
        """
        Standard method to get likes count for content objects.
        
        Args:
            obj: The content object (blog, video, podcast, ideation)
            
        Returns:
            int: The number of likes
        """
        return obj.likes.count()
    
    def get_dislikes_count(self, obj):
        """
        Standard method to get dislikes count for content objects.
        
        Args:
            obj: The content object (blog, video, podcast, ideation)
            
        Returns:
            int: The number of dislikes
        """
        return obj.dislikes.count()
    
    def get_comments_count(self, obj):
        """
        Standard method to get comments count for content objects.
        
        Args:
            obj: The content object (blog, video, podcast, ideation)
            
        Returns:
            int: The number of comments
        """
        return obj.comments.count()
    
    def get_is_liked_by_user(self, obj):
        """
        Standard method to check if the current user has liked the content.
        
        Args:
            obj: The content object (blog, video, podcast, ideation)
            
        Returns:
            bool: True if the user has liked the content, False otherwise
        """
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            return obj.likes.filter(user=request.user).exists()
        return False
    
    def get_is_disliked_by_user(self, obj):
        """
        Standard method to check if the current user has disliked the content.
        
        Args:
            obj: The content object (blog, video, podcast, ideation)
            
        Returns:
            bool: True if the user has disliked the content, False otherwise
        """
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            return obj.dislikes.filter(user=request.user).exists()
        return False


class ContentLikeViewMixin:
    """
    Reusable mixin for like views across different content modules.
    Provides consistent like/unlike functionality.
    """
    
    def get_like_model(self):
        """
        Override this method in subclasses to return the appropriate like model.
        
        Returns:
            Model: The like model class
        """
        raise NotImplementedError("Subclasses must implement get_like_model()")
    
    def get_content_model(self):
        """
        Override this method in subclasses to return the appropriate content model.
        
        Returns:
            Model: The content model class
        """
        raise NotImplementedError("Subclasses must implement get_content_model()")
    
    def get_content_id_kwarg(self):
        """
        Override this method in subclasses to return the content ID kwarg name.
        
        Returns:
            str: The kwarg name for content ID (e.g., 'blog_id', 'video_id')
        """
        raise NotImplementedError("Subclasses must implement get_content_id_kwarg()")
    
    def create_like(self, request, *args, **kwargs):
        """
        Standard like creation logic that can be reused across modules.
        Implements YouTube-like behavior: liking removes dislikes and vice versa.
        
        Args:
            request: The HTTP request
            *args: Additional arguments
            **kwargs: Additional keyword arguments
            
        Returns:
            Response: The HTTP response
        """
        content_id = self.kwargs.get(self.get_content_id_kwarg())
        user = request.user
        content_model = self.get_content_model()
        like_model = self.get_like_model()
        
        # Get the corresponding dislike model
        dislike_model = self.get_dislike_model()

        # Check if content exists and is accessible
        try:
            content = content_model.objects.get(id=content_id)
            if not content.visibility and content.user != user:
                raise PermissionDenied("You don't have permission to like this content")
        except content_model.DoesNotExist:
            raise NotFound("Content not found")

        # Check for existing like (including soft-deleted ones)
        like = like_model.all_objects.filter(user=user, **{f"{content_model.__name__.lower()}": content_id}).first()
        
        # Check for existing dislike (including soft-deleted ones)
        dislike = dislike_model.all_objects.filter(user=user, **{f"{content_model.__name__.lower()}": content_id}).first()

        if like:
            if like.is_active:
                # Already liked — soft delete it
                like.delete()
                return Response({"detail": "Removed from likes."}, status=status.HTTP_200_OK)
            else:
                # Previously liked but soft-deleted — reactivate it
                like.undelete()
                # Remove any active dislike when liking
                if dislike and dislike.is_active:
                    dislike.delete()
                return Response({"detail": "Added to likes."}, status=status.HTTP_200_OK)
        else:
            # Never liked — create new like
            data = request.data.copy()
            data[f"{content_model.__name__.lower()}"] = content_id
            
            serializer = self.get_serializer(data=data)
            serializer.is_valid(raise_exception=True)
            serializer.save(user=user)
            
            # Remove any active dislike when liking
            if dislike and dislike.is_active:
                dislike.delete()
                
            return Response({"detail": "Added to likes."}, status=status.HTTP_200_OK)


class ContentDislikeViewMixin:
    """
    Reusable mixin for dislike views across different content modules.
    Provides consistent dislike/undislike functionality.
    """
    
    def get_dislike_model(self):
        """
        Override this method in subclasses to return the appropriate dislike model.
        
        Returns:
            Model: The dislike model class
        """
        raise NotImplementedError("Subclasses must implement get_dislike_model()")
    
    def get_content_model(self):
        """
        Override this method in subclasses to return the appropriate content model.
        
        Returns:
            Model: The content model class
        """
        raise NotImplementedError("Subclasses must implement get_content_model()")
    
    def get_content_id_kwarg(self):
        """
        Override this method in subclasses to return the content ID kwarg name.
        
        Returns:
            str: The kwarg name for content ID (e.g., 'blog_id', 'video_id')
        """
        raise NotImplementedError("Subclasses must implement get_content_id_kwarg()")
    
    def create_dislike(self, request, *args, **kwargs):
        """
        Standard dislike creation logic that can be reused across modules.
        Implements YouTube-like behavior: disliking removes likes and vice versa.
        
        Args:
            request: The HTTP request
            *args: Additional arguments
            **kwargs: Additional keyword arguments
            
        Returns:
            Response: The HTTP response
        """
        content_id = self.kwargs.get(self.get_content_id_kwarg())
        user = request.user
        content_model = self.get_content_model()
        dislike_model = self.get_dislike_model()
        
        # Get the corresponding like model
        like_model = self.get_like_model()

        # Check if content exists and is accessible
        try:
            content = content_model.objects.get(id=content_id)
            if not content.visibility and content.user != user:
                raise PermissionDenied("You don't have permission to dislike this content")
        except content_model.DoesNotExist:
            raise NotFound("Content not found")

        # Check for existing dislike (including soft-deleted ones)
        dislike = dislike_model.all_objects.filter(user=user, **{f"{content_model.__name__.lower()}": content_id}).first()
        
        # Check for existing like (including soft-deleted ones)
        like = like_model.all_objects.filter(user=user, **{f"{content_model.__name__.lower()}": content_id}).first()

        if dislike:
            if dislike.is_active:
                # Already disliked — soft delete it
                dislike.delete()
                return Response({"detail": "Removed from dislikes."}, status=status.HTTP_200_OK)
            else:
                # Previously disliked but soft-deleted — reactivate it
                dislike.undelete()
                # Remove any active like when disliking
                if like and like.is_active:
                    like.delete()
                return Response({"detail": "Added to dislikes."}, status=status.HTTP_200_OK)
        else:
            # Never disliked — create new dislike
            data = request.data.copy()
            data[f"{content_model.__name__.lower()}"] = content_id
            
            serializer = self.get_serializer(data=data)
            serializer.is_valid(raise_exception=True)
            serializer.save(user=user)
            
            # Remove any active like when disliking
            if like and like.is_active:
                like.delete()
                
            return Response({"detail": "Added to dislikes."}, status=status.HTTP_200_OK)


class ContentCommentViewMixin:
    """
    Reusable mixin for comment views across different content modules.
    Provides consistent comment functionality.
    """
    
    def get_comment_model(self):
        """
        Override this method in subclasses to return the appropriate comment model.
        
        Returns:
            Model: The comment model class
        """
        raise NotImplementedError("Subclasses must implement get_comment_model()")
    
    def get_content_model(self):
        """
        Override this method in subclasses to return the appropriate content model.
        
        Returns:
            Model: The content model class
        """
        raise NotImplementedError("Subclasses must implement get_content_model()")
    
    def get_content_id_kwarg(self):
        """
        Override this method in subclasses to return the content ID kwarg name.
        
        Returns:
            str: The kwarg name for content ID (e.g., 'blog_id', 'video_id')
        """
        raise NotImplementedError("Subclasses must implement get_content_id_kwarg()")
    
    def get_comment_queryset(self):
        """
        Standard queryset for comments that can be reused across modules.
        
        Returns:
            QuerySet: The comment queryset
        """
        content_id = self.kwargs.get(self.get_content_id_kwarg())
        user = self.request.user
        content_model = self.get_content_model()
        comment_model = self.get_comment_model()
        
        # Check if content exists and is accessible
        try:
            content = content_model.objects.get(id=content_id)
            if not content.visibility and content.user != user:
                raise PermissionDenied("You don't have permission to view comments for this content")
        except content_model.DoesNotExist:
            raise NotFound("Content not found")
            
        return comment_model.objects.filter(**{f"{content_model.__name__.lower()}": content_id}).select_related('user').order_by('-created_at')
    
    def create_comment(self, request, *args, **kwargs):
        """
        Standard comment creation logic that can be reused across modules.
        
        Args:
            request: The HTTP request
            *args: Additional arguments
            **kwargs: Additional keyword arguments
            
        Returns:
            Response: The HTTP response
        """
        content_id = self.kwargs.get(self.get_content_id_kwarg())
        user = request.user
        content_model = self.get_content_model()

        # Check if content exists and is accessible
        try:
            content = content_model.objects.get(id=content_id)
            if not content.visibility and content.user != user:
                raise PermissionDenied("You don't have permission to comment on this content")
        except content_model.DoesNotExist:
            raise NotFound("Content not found")

        data = request.data.copy()
        data[f"{content_model.__name__.lower()}"] = content_id
        
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)
