import { vi, type TranslationSchema } from './vi';
import { en } from './en';
import type { AppLanguage } from '@/types/storage';

export const translations: Record<AppLanguage, TranslationSchema> = {
  vi,
  en,
};

export type { TranslationSchema };
