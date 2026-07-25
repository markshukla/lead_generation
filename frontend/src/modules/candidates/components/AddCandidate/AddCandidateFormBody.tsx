'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CompensationSection } from '@/modules/candidates/components/AddCandidate/CompensationSection';
import { DocumentsSection } from '@/modules/candidates/components/AddCandidate/DocumentsSection';
import { IdentitySection } from '@/modules/candidates/components/AddCandidate/IdentitySection';
import { ProfessionalSection } from '@/modules/candidates/components/AddCandidate/ProfessionalSection';
import { ProfilesSection } from '@/modules/candidates/components/AddCandidate/ProfilesSection';
import { SkillsSection } from '@/modules/candidates/components/AddCandidate/SkillsSection';
import { StatusSection } from '@/modules/candidates/components/AddCandidate/StatusSection';
import type { AddCandidateFormSectionBaseProps } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';

type AddCandidateFormBodyProps = AddCandidateFormSectionBaseProps & {
    className?: string;
    banners?: ReactNode;
    extraSections?: ReactNode;
    secondaryEmailInput: string;
    setSecondaryEmailInput: (value: string) => void;
    onAddSecondaryEmail: () => void;
    onClearSecondaryEmailInputError?: () => void;
    skillInput: string;
    setSkillInput: (value: string) => void;
    tagInput: string;
    setTagInput: (value: string) => void;
    onAddSkill: () => void;
    onAddTag: () => void;
    offerLetterFile: File | null;
    onOfferLetterChange: (file: File | null) => void;
    savedOfferLetterUrl?: string | null;
    stripOfferLetter: boolean;
    onStripOfferLetter: () => void;
    offerLetterInputKey: number;
    offerLetterError?: string;
    isEdit?: boolean;
    onOfferLetterPreview?: () => void;
};

export function AddCandidateFormBody({
    banners,
    onClearSecondaryEmailInputError,
    className,
    extraSections,
    ...sectionProps
}: AddCandidateFormBodyProps) {
    return (
        <div className={cn('min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5', className)}>
            {banners}
            <IdentitySection
                {...sectionProps}
                setSecondaryEmailInput={(value) => {
                    sectionProps.setSecondaryEmailInput(value);
                    onClearSecondaryEmailInputError?.();
                }}
            />
            <ProfessionalSection {...sectionProps} />
            <DocumentsSection
                offerLetterFile={sectionProps.offerLetterFile}
                onOfferLetterChange={sectionProps.onOfferLetterChange}
                savedOfferLetterUrl={sectionProps.savedOfferLetterUrl}
                stripOfferLetter={sectionProps.stripOfferLetter}
                onStripOfferLetter={sectionProps.onStripOfferLetter}
                offerLetterInputKey={sectionProps.offerLetterInputKey}
                offerLetterError={sectionProps.offerLetterError}
                isEdit={sectionProps.isEdit}
                onOfferLetterPreview={sectionProps.onOfferLetterPreview}
            />
            <CompensationSection {...sectionProps} />
            <ProfilesSection {...sectionProps} />
            <StatusSection {...sectionProps} />
            <SkillsSection {...sectionProps} />
            {extraSections}
        </div>
    );
}
