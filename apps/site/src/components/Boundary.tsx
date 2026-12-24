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
    resetKey?: string;
  },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(before: { resetKey?: string }) {
    if (this.state.error && before.resetKey !== this.props.resetKey)
      this.setState({ error: null });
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

/** One slow part of a page: its skeleton until its data streams in, and if it fails a notice with Try again, nothing at all (`quiet`, and always when GitHub no longer accepts the sign-in: the page says so once) or what `error` draws. A new `resetKey` asks afresh. */
export function Section({
  fallback,
  quiet = false,
  title,
  error,
  resetKey,
  children,
}: {
  fallback: ReactNode;
  quiet?: boolean;
  title?: string;
  error?: (error: Error, retry: () => void) => ReactNode;
  resetKey?: string;
  children: ReactNode;
}) {
  const { reset } = useQueryErrorResetBoundary();
  return (
    <Catch quiet={quiet} onRetry={reset} title={title} render={error} resetKey={resetKey}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </Catch>
  );
}
