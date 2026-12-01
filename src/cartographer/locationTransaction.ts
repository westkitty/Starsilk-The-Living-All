export interface LocationLoadToken {
  generation: number;
  locationId: string;
}

/**
 * C01 — Transactional Location Switching coordinator.
 * Assigns monotonic generation IDs so delayed async asset loads from
 * abandoned locations are cleanly rejected and disposed.
 */
export class LocationLoadCoordinator {
  private generation = 0;
  private activeLocationId: string | null = null;
  private lastError: string | null = null;

  public beginLoad(locationId: string): LocationLoadToken {
    this.generation += 1;
    this.activeLocationId = locationId;
    this.lastError = null;
    return { generation: this.generation, locationId };
  }

  public isCurrent(token: LocationLoadToken): boolean {
    return token.generation === this.generation && token.locationId === this.activeLocationId;
  }

  public getCurrentGeneration(): number {
    return this.generation;
  }

  public getActiveLocationId(): string | null {
    return this.activeLocationId;
  }

  public recordFailure(token: LocationLoadToken, err: unknown): void {
    if (!this.isCurrent(token)) return;
    this.lastError = err instanceof Error ? err.message : String(err);
  }

  public getLastError(): string | null {
    return this.lastError;
  }
}
