// Web Bluetooth transport for BLE OBD adapters (works in Bluefy on iPhone
// and Chrome on Android/desktop). BLE OBD adapters have no standard service,
// so we ask for the common ones and pick the read and write channels by their
// properties, the same approach the LTSupportAutomotive library uses.

export const KNOWN_SERVICES = [
  0xfff0, // most ELM327-style BLE adapters
  0xffe0, // HM-10 style modules
  0xbeef,
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Vgate / OBDLink-style
  0x18f0,
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip transparent UART
];

export const hasWebBluetooth = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;

const normalizeUuid = (u) => {
  const s = String(u).trim().toLowerCase();
  if (/^(0x)?[0-9a-f]{4}$/.test(s)) return parseInt(s.replace('0x', ''), 16);
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) return s;
  return null;
};

export class BleTransport {
  constructor({ extraServices = [] } = {}) {
    this.extra = extraServices.map(normalizeUuid).filter((x) => x !== null);
    this.onData = null;
    this.onDisconnect = null;
    this.device = null;
    this.writeChar = null;
    this.notifyChar = null;
    this.decoder = new TextDecoder();
    this.encoder = new TextEncoder();
    this.userClosed = false;
    this._onDisc = () => {
      this.writeChar = null;
      if (!this.userClosed) this.onDisconnect?.();
    };
    this._onValue = (e) => this.onData?.(this.decoder.decode(e.target.value));
  }

  get name() {
    return this.device?.name || 'OBD adapter';
  }

  get services() {
    return [...KNOWN_SERVICES, ...this.extra];
  }

  // Shows the browser's device picker. Must be called from a tap.
  async connect() {
    if (!hasWebBluetooth()) throw Object.assign(new Error('NO_WEB_BLUETOOTH'), { code: 'NO_WEB_BLUETOOTH' });
    this.userClosed = false;
    this.device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: this.services });
    this.device.addEventListener('gattserverdisconnected', this._onDisc);
    await this._openGatt();
  }

  async reconnect() {
    if (!this.device) throw new Error('No device');
    await this._openGatt();
  }

  async _openGatt() {
    const server = await this.device.gatt.connect();
    let services = [];
    try {
      services = await server.getPrimaryServices();
    } catch {
      for (const uuid of this.services) {
        try {
          services.push(await server.getPrimaryService(uuid));
        } catch {
          /* not on this adapter */
        }
      }
    }
    let pick = null;
    for (const svc of services) {
      let chars = [];
      try {
        chars = await svc.getCharacteristics();
      } catch {
        continue;
      }
      const both = chars.find((c) => (c.properties.notify || c.properties.indicate) && (c.properties.write || c.properties.writeWithoutResponse));
      const notify = both || chars.find((c) => c.properties.notify || c.properties.indicate);
      const write = both || chars.find((c) => c.properties.writeWithoutResponse || c.properties.write);
      if (notify && write) {
        pick = { svc, notify, write };
        break;
      }
    }
    if (!pick) {
      try {
        this.device.gatt.disconnect();
      } catch {
        /* ignore */
      }
      throw Object.assign(new Error('NO_SERIAL_SERVICE'), { code: 'NO_SERIAL_SERVICE', found: services.map((s) => s.uuid) });
    }
    this.serviceUuid = pick.svc.uuid;
    this.notifyChar = pick.notify;
    this.writeChar = pick.write;
    this.notifyChar.addEventListener('characteristicvaluechanged', this._onValue);
    await this.notifyChar.startNotifications();
  }

  async write(text) {
    if (!this.writeChar) throw new Error('Not connected');
    const bytes = this.encoder.encode(text);
    const c = this.writeChar;
    for (let i = 0; i < bytes.length; i += 20) {
      const chunk = bytes.slice(i, i + 20);
      if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) await c.writeValueWithoutResponse(chunk);
      else if (c.writeValueWithResponse) await c.writeValueWithResponse(chunk);
      else await c.writeValue(chunk);
    }
  }

  async disconnect() {
    this.userClosed = true;
    try {
      this.notifyChar?.removeEventListener('characteristicvaluechanged', this._onValue);
      if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    } catch {
      /* ignore */
    }
  }
}
