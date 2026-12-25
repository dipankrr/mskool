import { Card, Skeleton } from "@/features/fees/desk/ui";

/**
 * Home before it is known who is looking: the same boxes in the same places,
 * so the page fills in once instead of changing shape on the way.
 */
export function HomeSkeleton() {
  return (
    <div className="pb-8" aria-hidden>
      <div className="mt-2 mb-5">
        <Skeleton className="h-[35px] w-72 max-w-full" />
        <Skeleton className="mt-2.5 h-4 w-56" />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[52px] rounded-xl bg-card shadow-card" />)}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="col-span-full grid grid-cols-[repeat(auto-fit,minmax(min(100%,206px),1fr))] gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="rounded-[14px] bg-card px-[18px] pt-4 pb-3.5 shadow-card">
              <Skeleton className="h-6 w-32" />
              <div className="mt-3 flex flex-col gap-2.5">
                <Skeleton className="h-8 w-28" />
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="mt-1 h-9 w-full" />
              </div>
            </div>
          ))}
        </div>
        {["xl:col-span-7", "xl:col-span-5"].map((span) => (
          <div key={span} className={span}>
            <Card>
              <div className="flex h-[420px] flex-col gap-6 p-[18px]">
                {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
              </div>
            </Card>
          </div>
        ))}
      </div>
    </div>
  );
}
