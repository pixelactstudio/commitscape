import { Component, Suspense, type ReactNode } from "react";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import { SectionState } from "@commitscape/ui/sheet";
import { isTokenLost } from "#/lib/token-lost";
class Catch extends Component<
  { children: ReactNode; quiet?: boolean; note?: string; onRetry?: () => void; minHeight?: number },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const error = this.state.error;
    if (error && (this.props.quiet || isTokenLost(error))) return null;
    const retry = () => {
      this.props.onRetry?.();
      this.setState({ error: null });
    };
    if (error && this.props.note !== undefined)
      return (
        <div
          role="alert"
          className={`flex min-w-0 flex-col items-start justify-center gap-1 p-4 ${this.props.note}`}
        >
          <span className="type-caption text-pretty">
            {error.message || "This part could not be drawn."}
          </span>
          <button type="button" onClick={retry} className="plain-button inline-link type-caption">
            Try again
          </button>
        </div>
      );
    if (error)
      return (
        <SectionState
          kind="error"
          title="This part could not be drawn"
          text={error.message || undefined}
          action={{ label: "Try again", onClick: retry }}
          minHeight={this.props.minHeight ?? 160}
        />
      );
    return this.props.children;
  }
}

/** One slow part of a page: its skeleton until its data streams in, and if it fails a banner with Try again, nothing at all (`quiet`, and always when GitHub no longer accepts the sign-in: the page says so once) or, in a small slot, a short note (`note` is its classes). */
export function Section({
  fallback,
  quiet = false,
  note,
  minHeight,
  children,
}: {
  fallback: ReactNode;
  quiet?: boolean;
  note?: string;
  minHeight?: number;
  children: ReactNode;
}) {
  const { reset } = useQueryErrorResetBoundary();
  return (
    <Catch quiet={quiet} note={note} onRetry={reset} minHeight={minHeight}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </Catch>
  );
}
