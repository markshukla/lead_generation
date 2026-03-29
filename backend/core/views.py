from rest_framework import generics, status
from rest_framework.response import Response


class ServiceAPIView(generics.GenericAPIView):
    response_status = status.HTTP_200_OK
    response_message = "Action was successfully performed."

    def get_response_payload(self, results):
        response_data = {"success": True, "message": self.response_message}
        if results:
            response_data["data"] = results
        return response_data

    def perform(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        results = self.process_request(request, serializer)
        return Response(
            self.get_response_payload(results),
            status=self.response_status,
        )

    def process_request(self, request, serializer):
        pass


class PostServiceAPIView(ServiceAPIView):
    def post(self, request, *args, **kwargs):
        return self.perform(request, args, kwargs)


class PutServiceAPIView(ServiceAPIView):
    def put(self, request, *args, **kwargs):
        return self.perform(request, args, kwargs)
