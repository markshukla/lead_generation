export const ADD_CANDIDATE_IC =
    'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500';

export const ADD_CANDIDATE_IC_ERR =
    'w-full px-3 py-2.5 text-sm border border-red-400 rounded-lg bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-400';

export const ADD_CANDIDATE_LC = 'block text-xs font-semibold text-gray-600 mb-1';

export const ADD_CANDIDATE_FILE_INPUT =
    'block w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-purple-50 file:text-purple-700 hover:file:bg-purple-100 file:cursor-pointer cursor-pointer';

export const ADD_CANDIDATE_DOC_ACTION_PREVIEW =
    'inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-gray-200 text-gray-700 bg-white hover:bg-gray-50 transition disabled:opacity-40 disabled:pointer-events-none';

export const ADD_CANDIDATE_DOC_ACTION_REMOVE =
    'inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-red-200 text-red-600 bg-white hover:bg-red-50 transition';

export function AddCandidateSectionTitle({ title }: { title: string }) {
    return (
        <h3 className="mb-3 border-b border-purple-100 pb-1 text-xs font-bold uppercase tracking-wider text-purple-700">
            {title}
        </h3>
    );
}
