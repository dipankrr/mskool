export declare const RESERVED: string[];
export declare function schoolHost(base?: string): string;
export declare function schoolRewrites(): {
  source: string;
  has: ({ type: "host"; value: string } | { type: "query"; key: string; value: string })[];
  destination: string;
}[];
