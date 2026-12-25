import { Spinner } from "@/components/ui/spinner";

/** Only for a wait long enough to notice: on a quick load a spinner is one more flash before the page. */
export default function Loading() {
  return (
    <div className="flex min-h-screen animate-in items-center justify-center delay-700 duration-300 fill-mode-backwards fade-in">
      <Spinner className="size-16" />
    </div>
  );
}
