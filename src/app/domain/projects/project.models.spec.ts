import { describe, expect, it } from 'vitest';
import { progressRuleText } from './project.models';

describe('progressRuleText', () => {
  it('translates the server code and passes other text through', () => {
    expect(progressRuleText('leaf-items-done-over-counted')).toBe('التقدّم = الأعمال الطرفية المنجزة ÷ الأعمال الطرفية المحتسبة.');
    expect(progressRuleText('معادلة مخصصة')).toBe('معادلة مخصصة');
  });
});
