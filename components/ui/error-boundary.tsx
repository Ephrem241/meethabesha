"use client";

import { RefreshCw, WifiOff } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";

type Props = {
  children: React.ReactNode;
  /** Shown in the default fallback, e.g. "profiles". */
  what?: string;
  className?: string;
  /** Custom fallback instead of the default retry card. */
  fallback?: React.ReactNode;
};

/**
 * Keeps a failing data section (e.g. a Convex query error) from taking down the whole page.
 * "Try again" remounts the children, which re-subscribes their queries.
 */
export class SectionErrorBoundary extends React.Component<Props, { error: Error | null; key: number }> {
  state = { error: null as Error | null, key: 0 };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  private retry = () => this.setState((s) => ({ error: null, key: s.key + 1 }));

  render() {
    if (this.state.error) {
      if (this.props.fallback !== undefined) return this.props.fallback;
      return (
        <EmptyState
          className={this.props.className}
          icon={<WifiOff />}
          title={`We couldn't load ${this.props.what ?? "this section"}`}
          description="Check your connection and try again in a moment."
          action={
            <Button variant="secondary" onClick={this.retry}>
              <RefreshCw /> Try again
            </Button>
          }
        />
      );
    }
    return <React.Fragment key={this.state.key}>{this.props.children}</React.Fragment>;
  }
}
