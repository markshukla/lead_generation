export { BulkEmailModal } from '@/modules/bulk-email/components/BulkEmailModal';
export { BulkEmailPage } from '@/modules/bulk-email/pages/BulkEmailPage';
export { useBulkEmail, useBulkEmailCampaign } from '@/modules/bulk-email/hooks/useBulkEmailCampaign';
export type {
    BulkEmailJobContext,
    BulkEmailLaunchConfig,
    BulkEmailRecipient,
    BulkEmailRecipientInput,
    BulkEmailSource,
} from '@/modules/bulk-email/types';
export {
    buildJobContextFromJob,
    createLaunchConfig,
    recipientInputsFromCandidates,
    recipientsFromInputs,
    resolveSelectedCandidatesForJob,
} from '@/modules/bulk-email/utils/recipients';
