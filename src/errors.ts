export class CampsiteError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends CampsiteError {
  constructor(message: string) {
    super(message, "VALIDATION_ERROR");
  }
}

export class ProviderError extends CampsiteError {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly status?: number,
  ) {
    super(message, "PROVIDER_ERROR");
  }
}

export class ProviderSearchError extends ProviderError {
  constructor(message: string, provider: string, status?: number) {
    super(message, provider, status);
    this.code = "PROVIDER_SEARCH_ERROR";
  }
}

export class NoResultsError extends CampsiteError {
  constructor(message: string) {
    super(message, "NO_RESULTS");
  }
}
