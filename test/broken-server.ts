// A server whose connection breaks while it sends a body: it promises
// 100 bytes, sends 5 and closes the socket. For tests of a server that
// stops answering in the middle of a response.
import { createServer, type AddressInfo } from "node:net";

export async function brokenServer(): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const server = createServer((socket) => {
    socket.once("data", () => {
      socket.write(
        "HTTP/1.1 200 OK\r\ncontent-type: text/turtle\r\ncontent-length: 100\r\n\r\nhello",
      );
      socket.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
