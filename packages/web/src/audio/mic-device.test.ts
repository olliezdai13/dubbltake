import { describe, expect, it } from "vitest"
import { micOptions } from "./mic-device"

const device = (kind: MediaDeviceKind, deviceId: string, label = ""): MediaDeviceInfo =>
  ({ kind, deviceId, label, groupId: "", toJSON: () => ({}) }) as MediaDeviceInfo

describe("micOptions", () => {
  it("lists mics only, without Chrome's default and communications stand-ins", () => {
    const options = micOptions([
      device("audioinput", "default", "Default - Desk mic"),
      device("audioinput", "communications", "Communications - Desk mic"),
      device("audioinput", "a1", "Desk mic"),
      device("audiooutput", "o1", "Speakers"),
      device("audioinput", "a2", "Headset"),
    ])
    expect(options).toEqual([
      { deviceId: "a1", label: "Desk mic" },
      { deviceId: "a2", label: "Headset" },
    ])
  })

  it("lists nothing while the browser hides the mics", () => {
    expect(micOptions([device("audioinput", "")])).toEqual([])
  })
})
