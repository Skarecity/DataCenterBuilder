import { Component, Suspense, type ReactNode } from 'react'
import { create } from 'zustand'

/** True once a model could not be loaded, so the reader is told why machines look plain. */
export const useModelsMissing = create(() => ({ missing: false }))

/** A missing or broken model shows its stand-in instead of taking the scene down. */
export class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidCatch() { useModelsMissing.setState({ missing: true }) }
  override render() { return this.state.failed ? this.props.fallback : <Suspense fallback={this.props.fallback}>{this.props.children}</Suspense> }
}
