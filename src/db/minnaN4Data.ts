import { MINNA_N4_LESSONS_26_TO_38 } from './minnaN4Lessons26To38';
import { MINNA_N4_LESSONS_39_TO_50 } from './minnaN4Lessons39To50';
import { MINNA_N4_SUPPLEMENTAL_2ND_ED } from './minnaN4LessonsSupplemental';

export { MINNA_N4_DECK_ID, buildMinnaN4Cards, conjugateMinnaMasuVerb } from './minnaN4Helpers';
export type { MinnaN4Tuple, VerbGroupTag } from './minnaN4Helpers';

export const MINNA_N4_TUPLES = [
  ...MINNA_N4_LESSONS_26_TO_38,
  ...MINNA_N4_LESSONS_39_TO_50,
  ...MINNA_N4_SUPPLEMENTAL_2ND_ED,
] as const;
