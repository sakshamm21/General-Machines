import type { BuildingType } from '../types';

export interface BuildingTypeInfo {
  id: BuildingType;
  label: string;
  thai: string;
  blurb: string;
}

/** Building types offered in the UI (R9.3: condo and apartment share one rule set). */
export const BUILDING_TYPES: BuildingTypeInfo[] = [
  { id: 'residential', label: 'Condo / apartment', thai: 'อาคารอยู่อาศัยรวม', blurb: 'Multi-family residential; capped at 1,000 m² in ศ.1/ศ.2.' },
  { id: 'house', label: 'Detached house', thai: 'บ้านเดี่ยว', blurb: 'Exempt from FAR and OSR; height, open space and setbacks still apply.' },
  { id: 'shop', label: 'Shop', thai: 'อาคารพาณิชย์', blurb: 'Commercial: always class 2 setbacks and a 2 m rear walkway; 1,000 m² cap.' },
  { id: 'office', label: 'Office', thai: 'อาคารสำนักงาน', blurb: 'Private offices are capped at 300 m² in sub-area 1.' },
  { id: 'hotel', label: 'Hotel', thai: 'โรงแรม', blurb: 'Not permitted for new buildings in sub-area 1.' },
];

export const typeLabel = (t: BuildingType) => BUILDING_TYPES.find((b) => b.id === t)?.label ?? t;
