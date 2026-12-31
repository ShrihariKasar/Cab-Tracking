import { io, Socket } from 'socket.io-client';
import { ENV } from '../config/env';
import { getToken } from './secureStorage';

class SocketManager {
  private socket: Socket | null = null;
  private currentToken: string | null = null;

  async connect(): Promise<Socket | null> {
    const token = await getToken();
    if (!token) return null;

    if (this.socket && this.currentToken !== token) {
      this.socket.disconnect();
      this.socket = null;
      this.currentToken = null;
    }

    if (this.socket) {
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return this.socket;
    }

    this.currentToken = token;
    this.socket = io(ENV.SOCKET_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
    });
    return this.socket;
  }

  async ensureConnected(timeoutMs = 6000): Promise<Socket | null> {
    const sock = await this.connect();
    if (!sock) return null;
    if (sock.connected) return sock;

    return new Promise<Socket | null>((resolve) => {
      let done = false;
      const finish = (res: Socket | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        sock.off('connect', onConnect);
        resolve(res);
      };
      const onConnect = () => finish(sock);
      const timer = setTimeout(() => finish(sock.connected ? sock : null), timeoutMs);
      sock.once('connect', onConnect);
      if (!sock.connected) {
        sock.connect();
      }
    });
  }

  getSocket(): Socket | null {
    return this.socket;
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.currentToken = null;
  }
}

export const socketManager = new SocketManager();
