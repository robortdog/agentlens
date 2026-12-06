// Imported first by every test file: any attempt to reach the network fails the test.
import dns from "node:dns";
import net from "node:net";

const deny = (what: string) => () => {
  throw new Error(`network access in tests is not allowed (${what})`);
};
const patch = (obj: object, key: string, what: string) => Object.defineProperty(obj, key, { value: deny(what), configurable: true, writable: true });
patch(globalThis, "fetch", "fetch");
patch(dns, "reverse", "dns.reverse");
patch(dns, "lookup", "dns.lookup");
patch(dns.promises, "reverse", "dns.promises.reverse");
patch(dns.promises, "lookup", "dns.promises.lookup");
patch(net, "connect", "net.connect");
