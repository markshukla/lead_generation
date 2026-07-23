import requests

url = "http://127.0.0.1:8000/candidates/candidates/score-jd/"

resume_path = r"C:\KPRO\Nitesh\lead generatation\lead_generation\YogeshDhatrak_Senior_Android_Developer (1).docx"
jd_path = r"C:\KPRO\Nitesh\lead generatation\lead_generation\pasted-job-description (1).txt"

with open(resume_path, "rb") as resume_file, open(jd_path, "rb") as jd_file:
    files = {
        "resume": ("YogeshDhatrak_Senior_Android_Developer (1).docx", resume_file, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        "jd": ("pasted-job-description (1).txt", jd_file, "text/plain")
    }
    response = requests.post(url, files=files)

print("Status Code:", response.status_code)
import json
try:
    print(json.dumps(response.json(), indent=2))
except Exception as e:
    print("Response text:", response.text)
