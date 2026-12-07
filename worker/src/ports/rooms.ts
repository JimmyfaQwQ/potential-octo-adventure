/**
 * Interface 5 of 6: realtime rooms.
 *
 * Only phone pairing needs this (a phone acting as the laptop's camera), and
 * that belongs to the second milestone. Nothing in the first milestone uses a
 * room, so this file is the interface only: there is no implementation and
 * `Ports` does not carry one yet. The shape below is a first guess and should
 * be revisited when pairing is built.
 */

export interface Rooms {
  /** Hands a WebSocket upgrade request to the room, creating it if needed. */
  connect(roomId: string, request: Request): Promise<Response>;

  /** Sends a message to every connection in the room. */
  broadcast(roomId: string, message: string): Promise<void>;
}
