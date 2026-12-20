import React from 'react';
import { STRINGS } from '../../shared/i18n';
import type { LanguageCode } from '../../shared/types';

interface Props {
  language?: LanguageCode;
  fallbackTitle?: string;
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

  componentDidCatch() {
    // Error is safely isolated to this boundary; hook fail-safe remains intact.
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      const t = STRINGS[this.props.language || 'zh-CN'];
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
