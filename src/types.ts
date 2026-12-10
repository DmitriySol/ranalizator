export enum ThemeMode {
  LIGHT = 'light',
  DARK = 'dark',
}

export enum WoundType {
  ABRASION = 'Ссадина',
  LACERATION = 'Рваная рана',
  INCISION = 'Резаная рана',
  PUNCTURE = 'Колотая рана',
  BURN = 'Ожог',
  ULCER = 'Язва',
  OTHER = 'Другое',
}

export interface Point {
  x: number;
  y: number;
}

export interface HistoryRecord {
  date: string;
  image_path?: string;
  wound_type: string;
  area: number;
  volume: number | null;
  depth: number;
  reference_length: number;
  patient: string;
  doctor?: string;
  comment?: string;
}

export interface ImageTransform {
  brightness: number;
  contrast: number;
  rotation: number; // 0, 90, 180, 270
  flipH: boolean;
  flipV: boolean;
}
