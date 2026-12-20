import React from 'react';
import { STRINGS } from '../../shared/i18n';
import type { LanguageCode } from '../../shared/types';

interface Props {
  language?: LanguageCode;
  fallbackTitle?: string;
  silentOnError?: boolean;
  resetKey?: string | number;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message || 'Unexpected render error' };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  componentDidCatch() {
    // Error is safely isolated to this boundary; Antigravity native flow is untouched.
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.silentOnError) return null;
      const t = STRINGS[this.props.language || 'zh-CN'] || STRINGS['zh-CN'];
      return (
        <div className="rp-error-box" role="alert">
          <div className="rp-error-title">{this.props.fallbackTitle || t.errorTitle}</div>
          <div className="rp-error-detail">{this.state.errorMessage}</div>
          <button type="button" className="rp-btn rp-btn-ghost" onClick={this.handleRecover}>
            {t.errorRecover}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
