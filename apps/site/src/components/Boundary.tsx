import { Component, Suspense, type ReactNode } from "react";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import { failureOf } from "@commitscape/ui/arriving";
import { Notice } from "@commitscape/ui/ds";
import { isTokenLost } from "#/lib/token-lost";

class Catch extends Component<
  {
    children: ReactNode;
    quiet?: boolean;
    onRetry?: () => void;
    title?: string;
    render?: (error: Error, retry: () => void) => ReactNode;
  },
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
    if (error && this.props.render) return this.props.render(error, retry);
    if (error)
      return (
        <Notice kind="failed" wrap action={{ label: "Try again", onClick: retry }}>
          {this.props.title ?? "This part could not be drawn"}.{" "}
          {error.name === "TimeoutError"
            ? "GitHub took too long to answer. Try again in a moment."
            : failureOf(error).words}
        </Notice>
      );
    return this.props.children;
  }
}

/** One slow part of a page: its skeleton until its data streams in, and if it fails a notice with Try again, nothing at all (`quiet`, and always when GitHub no longer accepts the sign-in: the page says so once) or what `error` draws. */
export function Section({
  fallback,
  quiet = false,
  title,
  error,
  children,
}: {
  fallback: ReactNode;
  quiet?: boolean;
  title?: string;
  error?: (error: Error, retry: () => void) => ReactNode;
  children: ReactNode;
}) {
  const { reset } = useQueryErrorResetBoundary();
  return (
    <Catch quiet={quiet} onRetry={reset} title={title} render={error}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </Catch>
  );
}
