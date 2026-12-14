import { useState } from "react";

/**
 * Settings that save as they are picked. The choice shows at once and stays
 * while it is being saved; without this the control jumps back to the old
 * value until the server answers, which looks like a refusal. If the save
 * fails, the saved value comes back.
 */
export function useAhead<T extends object>(saved: T) {
  const [ahead, setAhead] = useState<Partial<T>>({});
  const showWhile = async <R>(change: Partial<T>, work: Promise<R>): Promise<R> => {
    setAhead(change);
    try {
      return await work;
    } finally {
      setAhead({});
    }
  };
  return { shown: { ...saved, ...ahead }, showWhile };
}
