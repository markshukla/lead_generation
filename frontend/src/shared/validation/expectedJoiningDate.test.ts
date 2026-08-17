import { describe, expect, it } from 'vitest';
import {
    EXPECTED_JOINING_PAST_MESSAGE,
    blockInvalidExpectedJoiningSave,
    todayDateInputValue,
    validateExpectedJoiningDate,
} from '@/shared/validation/expectedJoiningDate';

describe('expectedJoiningDate', () => {
    it('allows empty values', () => {
        expect(validateExpectedJoiningDate(undefined)).toBeUndefined();
        expect(validateExpectedJoiningDate('')).toBeUndefined();
        expect(validateExpectedJoiningDate(null)).toBeUndefined();
    });

    it('allows today and future dates', () => {
        const today = todayDateInputValue();
        const tomorrow = todayDateInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000));
        expect(validateExpectedJoiningDate(today)).toBeUndefined();
        expect(validateExpectedJoiningDate(tomorrow)).toBeUndefined();
    });

    it('blocks past dates', () => {
        const yesterday = todayDateInputValue(new Date(Date.now() - 24 * 60 * 60 * 1000));
        expect(validateExpectedJoiningDate(yesterday)).toBe(EXPECTED_JOINING_PAST_MESSAGE);
    });

    it('blockInvalidExpectedJoiningSave notifies and returns true for invalid values', () => {
        const yesterday = todayDateInputValue(new Date(Date.now() - 24 * 60 * 60 * 1000));
        const messages: string[] = [];
        expect(blockInvalidExpectedJoiningSave(yesterday, (message) => messages.push(message))).toBe(true);
        expect(messages).toEqual([EXPECTED_JOINING_PAST_MESSAGE]);
    });
});
