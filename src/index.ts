export {
  type ConfidenceFloorOptions,
  DEFAULT_DETECT_OPTIONS,
  type DetectedLanguage,
  type DetectOptions,
  isDetectedLanguage,
  type LanguageDetectorService,
  type ScriptHintOptions,
} from './contract.js';
export { createDetector, createLazyPredictor } from './detect.js';
export { type Candidate, createFastText, languageOf, type Predict } from './fasttext.js';
