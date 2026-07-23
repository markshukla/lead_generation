import json
import logging
import os
from decimal import Decimal

import google.generativeai as genai

from apps.candidates.ats.config import DEFAULT_JOB_MATCH_CONFIG
from apps.candidates.ats.constants import JOB_MATCH_TOTAL_POINTS

logger = logging.getLogger(__name__)

# Configure the Gemini API client
# Assuming GEMINI_API_KEY is available in the environment variables
genai.configure(api_key=os.environ.get("GEMINI_API_KEY", ""))


class GeminiScoringService:
    def __init__(self):
        # We use a model that supports JSON output natively
        self.model = genai.GenerativeModel("gemini-2.5-flash-lite")

    def build_prompt(self, resume_text: str, jd_text: str) -> str:
        """
        Constructs the prompt instructing Gemini to score the resume against the JD
        using the Node.js Adjustment Engine JSON format.
        """
        
        return f"""You are an expert ATS (Applicant Tracking System) and HR resume analyzer.

Your task is to:
1. Analyze the provided RESUME against the JOB DESCRIPTION (JD)
2. Calculate a matching score from 0-100 based on how well the resume matches the JD
3. Provide specific gaps, missing keywords, and actionable improvements.

**SCORING CRITERIA:**
- Salary (15%): Does the candidate's expected salary align with the budget/CTC?
- Location (10%): Does the candidate's location align with the job location?
- Experience (20%): Does the total years of experience meet the requirement?
- Notice Period (5%): Can the candidate join within the required timeframe?
- Optional Skills (10%): Does the candidate possess the nice-to-have skills?
- Mandatory Skills (30%): Does the candidate possess the non-negotiable required skills?
- Work from Office (5%): Is the candidate willing/able to work from the office if required?
- Permanent Employee (5%): Does the candidate's profile suit a permanent role vs contract?

OUTPUT FORMAT (JSON ONLY):
Return ONLY a valid JSON object matching this structure EXACTLY (no markdown, no prose):
{{
  "score": <number between 0-100>,
  "subScores": {{
    "salary": <0-15 integer>,
    "location": <0-10 integer>,
    "experience": <0-20 integer>,
    "noticePeriod": <0-5 integer>,
    "optionalSkills": <0-10 integer>,
    "mandatorySkills": <0-30 integer>,
    "workFromOffice": <0-5 integer>,
    "permanentEmployee": <0-5 integer>
  }},
  "gaps": [<array of strings describing key missing requirements>],
  "missingKeywords": [<array of specific technical terms/tools missing>],
  "improvements": [<array of strings for resume improvement>],
  "matchReason": "<brief summary of why this score was given>"
}}

Job Description:
```
{jd_text}
```

Resume:
```
{resume_text}
```
"""

    def score_resume_against_jd(self, resume_text: str, jd_text: str) -> dict:
        """
        Calls Gemini to score the resume and returns the parsed JSON feedback dictionary.
        """
        if not resume_text or not jd_text:
            return None

        prompt = self.build_prompt(resume_text, jd_text)
        
        try:
            logger.info("[LLM ATS] Calling Gemini API for JD Scoring (Node.js Flow)...")
            response = self.model.generate_content(
                prompt,
                generation_config=genai.types.GenerationConfig(
                    response_mime_type="application/json",
                    temperature=0.0,
                )
            )
            
            response_text = response.text.strip()
            # Failsafe for markdown JSON wrapper if the model ignores the mime_type instruction
            if response_text.startswith("```json"):
                response_text = response_text[7:]
                if response_text.endswith("```"):
                    response_text = response_text[:-3]
                    
            feedback = json.loads(response_text)
            
            # Ensure required keys exist
            if "score" not in feedback:
                logger.error("[LLM ATS] Gemini returned invalid JSON structure (missing 'score').")
                return None
                
            logger.info(f"[LLM ATS] Gemini scoring successful. Base Score: {feedback.get('score')}")
            return feedback
            
        except Exception as e:
            logger.error(f"[LLM ATS] Gemini API error: {str(e)}")
            return None

llm_scoring_service = GeminiScoringService()
