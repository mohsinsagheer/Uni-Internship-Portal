import { Component } from 'react'

export default class ErrorBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main role="alert" className="mx-auto max-w-lg p-8 text-slate-800">
        <h1 className="text-xl font-bold">The portal could not load this page</h1>
        <p className="my-4">Open your dashboard and check the latest saved status before submitting again.</p>
        <a className="rounded bg-cui-navy px-4 py-2 text-white" href="/">Open dashboard</a>
      </main>
    )
  }
}
