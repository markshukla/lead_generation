from rest_framework.pagination import PageNumberPagination


class CustomPagination(PageNumberPagination):
    """
    Standard pagination for all list endpoints.

    Query params:
      ?page=<n>    → page number (default: 1)
      ?size=<n>    → items per page (default: 10, max: 100)
    """

    page_size             = 10
    page_query_param      = "page"
    page_size_query_param = "size"
    max_page_size         = 100     # prevents ?size=999999 full-DB dumps