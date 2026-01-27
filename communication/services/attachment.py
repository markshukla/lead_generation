# import io
# import logging
# import pandas as pd
# from communication.models import LinkedInRawData

# logger = logging.getLogger(__name__)

# class AttachmentParserService:
#     @staticmethod
#     def process_linkedin_attachment(email_log, file_content, file_name):
#         """
#         Parses CSV/Excel bytes and saves each row as a LinkedInRawData record.
#         """
#         logger.info(f"Processing attachment: {file_name} for Email ID: {email_log.id}")
        
#         try:
#             # 1. Determine File Type and Load Data
#             if file_name.endswith('.csv'):
#                 try:
#                     df = pd.read_csv(io.BytesIO(file_content), encoding='utf-8')
#                 except UnicodeDecodeError:
#                     df = pd.read_csv(io.BytesIO(file_content), encoding='ISO-8859-1')
#             elif file_name.endswith(('.xls', '.xlsx')):
#                 df = pd.read_excel(io.BytesIO(file_content))
#             else:
#                 logger.warning(f"Unsupported file type: {file_name}")
#                 return 0

#             # 2. 
#             df = df.where(pd.notnull(df), "") 
            
#             # 3. Save Rows to Database
#             saved_count = 0
#             records_to_create = []

#             for _, row in df.iterrows():
#                 # Convert row to a plain Python dictionary
#                 row_data = row.to_dict()
                
#                 # Create the model instance (bulk_create is faster but let's stick to simple loop for debugging)
#                 records_to_create.append(
#                     LinkedInRawData(
#                         source_email_log=email_log,
#                         data=row_data,  # This saves the CSV row as JSON
#                         is_processed=False
#                     )
#                 )
#                 saved_count += 1

#             # Bulk insert for performance
#             if records_to_create:
#                 LinkedInRawData.objects.bulk_create(records_to_create)
#                 logger.info(f"Successfully saved {len(records_to_create)} rows from {file_name}")
            
#             return saved_count

#         except Exception as e:
#             logger.exception(f"Error parsing file {file_name}: {str(e)}")
#             return 0

"""
LinkedIn Attachment Parser Service
Parses CSV/Excel files from emails and saves rows to LinkedInRawData.
"""
import io
import logging
import pandas as pd
from typing import Optional
from communication.models import LinkedInRawData

logger = logging.getLogger(__name__)

class AttachmentParserService:
    
    SUPPORTED_FORMATS = {'.csv', '.xls', '.xlsx'}

    @staticmethod
    def process_linkedin_attachment(
        email_log,
        file_content: bytes,
        file_name: str
    ) -> int:
        """
        Parse CSV/Excel file and save rows to LinkedInRawData.
        
        Args:
            email_log: EmailLog instance
            file_content: Raw file bytes
            file_name: Original filename
            
        Returns:
            Number of rows saved (0 if parsing failed)
        """
        logger.info(f"📊 Parsing LinkedIn data: {file_name} (EmailLog ID: {email_log.id})")

        try:
            df = AttachmentParserService._load_dataframe(file_content, file_name)
            if df is None:
                return 0

            # Clean NaN values
            df = df.where(pd.notnull(df), "")
            
            # Bulk create records
            records_to_create = [
                LinkedInRawData(
                    source_email_log=email_log,
                    data=row.to_dict(),
                    is_processed=False,
                )
                for _, row in df.iterrows()
            ]

            if records_to_create:
                LinkedInRawData.objects.bulk_create(records_to_create, batch_size=500)
                logger.info(f"✅ Saved {len(records_to_create)} LinkedIn records from {file_name}")
                return len(records_to_create)
            else:
                logger.warning(f"⚠️ No data rows found in {file_name}")
                return 0

        except Exception as e:
            logger.exception(f"❌ Parse error for {file_name}: {e}")
            return 0

    @staticmethod
    def _load_dataframe(file_content: bytes, file_name: str) -> Optional[pd.DataFrame]:
        """Load DataFrame from CSV or Excel bytes"""
        try:
            if file_name.endswith('.csv'):
                try:
                    return pd.read_csv(io.BytesIO(file_content), encoding='utf-8')
                except UnicodeDecodeError:
                    return pd.read_csv(io.BytesIO(file_content), encoding='ISO-8859-1')
            elif file_name.endswith(('.xls', '.xlsx')):
                return pd.read_excel(io.BytesIO(file_content))
            else:
                logger.warning(f"Unsupported file format: {file_name}")
                return None
        except Exception as e:
            logger.error(f"Failed to load DataFrame from {file_name}: {e}")
            return None
