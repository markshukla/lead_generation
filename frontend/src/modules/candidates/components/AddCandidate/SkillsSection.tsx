'use client';

import { X } from 'lucide-react';
import {
    ADD_CANDIDATE_IC,
    ADD_CANDIDATE_LC,
    AddCandidateSectionTitle,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import type { AddCandidateFormSectionBaseProps } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';

type SkillsSectionProps = AddCandidateFormSectionBaseProps & {
    skillInput: string;
    setSkillInput: (value: string) => void;
    tagInput: string;
    setTagInput: (value: string) => void;
    onAddSkill: () => void;
    onAddTag: () => void;
};

export function SkillsSection({
    form,
    skillInput,
    setSkillInput,
    tagInput,
    setTagInput,
    onUpdate,
    onAddSkill,
    onAddTag,
}: SkillsSectionProps) {
    return (
        <div>
            <AddCandidateSectionTitle title="Skills & Tags" />
            <div className="space-y-3">
                <div>
                    <label className={ADD_CANDIDATE_LC}>Skills</label>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={skillInput}
                            onChange={(e) => setSkillInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    onAddSkill();
                                }
                            }}
                            placeholder="e.g. Python  (press Enter)"
                            className={ADD_CANDIDATE_IC}
                        />
                        <button
                            type="button"
                            onClick={onAddSkill}
                            className="shrink-0 rounded-lg bg-purple-600 px-3 py-2 text-sm text-white transition hover:bg-purple-700"
                        >
                            Add
                        </button>
                    </div>
                    {(form.skills?.length ?? 0) > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {form.skills!.map((skill) => (
                                <span
                                    key={skill}
                                    className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2.5 py-1 text-xs font-medium text-purple-700"
                                >
                                    {skill}
                                    <button
                                        type="button"
                                        onClick={() => onUpdate('skills', form.skills?.filter((item) => item !== skill))}
                                    >
                                        <X className="h-3 w-3" aria-hidden />
                                    </button>
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Tags</label>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={tagInput}
                            onChange={(e) => setTagInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    onAddTag();
                                }
                            }}
                            placeholder="e.g. Urgent  (press Enter)"
                            className={ADD_CANDIDATE_IC}
                        />
                        <button
                            type="button"
                            onClick={onAddTag}
                            className="shrink-0 rounded-lg bg-gray-600 px-3 py-2 text-sm text-white transition hover:bg-gray-700"
                        >
                            Add
                        </button>
                    </div>
                    {(form.tags?.length ?? 0) > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {form.tags!.map((tag) => (
                                <span
                                    key={tag}
                                    className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700"
                                >
                                    {tag}
                                    <button
                                        type="button"
                                        onClick={() => onUpdate('tags', form.tags?.filter((item) => item !== tag))}
                                    >
                                        <X className="h-3 w-3" aria-hidden />
                                    </button>
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
