import os
import uuid
import logging
import time
from threading import local
from pythonjsonlogger import jsonlogger

logger = logging.getLogger(__name__)

_thread_locals = local()

def get_current_request_id():
    """Retrieve the current request ID from thread locals."""
    return getattr(_thread_locals, 'request_id', None)

class AppJsonFormatter(jsonlogger.JsonFormatter):
    """
    Custom JSON formatter to ensure specific keys exactly match
    the user's enterprise standard (timestamp, level, logger, env).
    """
    def add_fields(self, log_record, record, message_dict):
        super(AppJsonFormatter, self).add_fields(log_record, record, message_dict)
        
        # 1. Standard key renaming
        if not log_record.get('timestamp'):
            log_record['timestamp'] = self.formatTime(record, self.datefmt)
        if 'asctime' in log_record: del log_record['asctime']
            
        if not log_record.get('level'):
            log_record['level'] = record.levelname
        if 'levelname' in log_record: del log_record['levelname']
            
        if not log_record.get('logger'):
            log_record['logger'] = record.name
        if 'name' in log_record: del log_record['name']

        # 2. Inject Context from Thread Locals
        log_record['request_id'] = getattr(_thread_locals, 'request_id', "-")
        log_record['user_id'] = getattr(_thread_locals, 'user_id', "-")
        log_record['session_id'] = getattr(_thread_locals, 'session_id', "-")
        log_record['path'] = getattr(_thread_locals, 'request_path', "-")
        log_record['method'] = getattr(_thread_locals, 'method', "-")
        
        # 3. Environment info
        log_record['env'] = os.environ.get("ENVIRONMENT", "development")

        # 4. Pull in specifics if they exist on the record (e.g. from extra={})
        if hasattr(record, 'status_code'):
            log_record['status_code'] = record.status_code
        if hasattr(record, 'duration_ms'):
            log_record['duration_ms'] = record.duration_ms


class RequestIdFilter(logging.Filter):
    """
    A logging filter that injects the current request ID into the log record.
    Primarily used for the colored console output.
    """
    def filter(self, record):
        record.request_id = get_current_request_id() or "-"
        record.user_id = getattr(_thread_locals, 'user_id', "-")
        record.session_id = getattr(_thread_locals, 'session_id', "-")
        record.request_path = getattr(_thread_locals, 'request_path', "-")
        return True


class RequestLoggingMiddleware:
    """
    Middleware that generates a unique UUID for each incoming request,
    stores it in thread-local storage, and logs request/response details.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # Generate and store request ID & basic context
        request_id = str(uuid.uuid4())
        _thread_locals.request_id = request_id
        _thread_locals.request_path = request.path
        _thread_locals.method = request.method
        
        # Handle User ID safely (checking if auth middleware has run)
        if hasattr(request, "user") and request.user.is_authenticated:
            _thread_locals.user_id = str(request.user.id)
        else:
            _thread_locals.user_id = "Anonymous"
            
        # Handle Session ID safely 
        if hasattr(request, "session") and request.session.session_key:
            _thread_locals.session_id = request.session.session_key
        else:
            _thread_locals.session_id = "-"
        
        # Log the incoming request
        logger.info(f"Incoming Request: {request.method} {request.get_full_path()}")
        
        # Start timer
        start_time = time.time()
        
        # Process the request
        response = self.get_response(request)
        
        # Re-check User ID in case it was updated during the request (e.g. login)
        if hasattr(request, "user") and getattr(request.user, "is_authenticated", False):
            _thread_locals.user_id = str(request.user.id)
        
        # Calculate duration
        duration_ms = round((time.time() - start_time) * 1000, 2)
        
        # Determine log level based on status code
        if response.status_code >= 500:
            log_method = logger.error
        elif response.status_code >= 400:
            log_method = logger.warning
        else:
            log_method = logger.info
        
        # Log the outgoing response including status_code and duration_ms on the record
        log_method(
            f"Outgoing Response: {request.method} {request.get_full_path()} - Status: {response.status_code} - Duration: {duration_ms}ms",
            extra={
                'status_code': response.status_code,
                'duration_ms': duration_ms
            }
        )
        
        # Remove all thread locals
        for attr in ['request_id', 'user_id', 'session_id', 'request_path', 'method']:
            if hasattr(_thread_locals, attr):
                delattr(_thread_locals, attr)
            
        return response
