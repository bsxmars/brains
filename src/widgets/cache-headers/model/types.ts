export interface CacheMode {
  label: string;
  policy: string;
  etag: boolean;
  note: string;
}

export type Outcome = 'miss' | 'fresh' | 'background' | 'unconditional' | 'modified' | 'validated';
