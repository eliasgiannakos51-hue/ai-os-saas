import { GlobeMark } from "@/components/ui/globe-mark";

/** What a customer sees around a payment (docs/QUEUE.md PAR-19): whose it is, one thing said, and whose page this is. They have no account here and never will. */
export function PayPage({ from, title, children, madeWith }: { /** The business that is paid. */ from?: string | null; title: string; children?: React.ReactNode; madeWith: string }) {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-6 py-10">
      <div className="w-full max-w-md">
        {from && <p data-testid="pay-from" className="break-words text-sm text-muted">{from}</p>}
        <h1 className="mt-2 break-words text-2xl font-semibold leading-tight text-foreground">{title}</h1>
        {children}
        <p className="mt-12 flex items-center gap-2 text-xs text-muted"><GlobeMark size={18} />{madeWith}</p>
      </div>
    </main>
  );
}
