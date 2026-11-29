// Phones and tablets. The feature id stays 'webDevices', so settings written before
// this was a mod still mean the same thing.
import { registerFeature } from '../../../features.js'

registerFeature('webDevices', { mod: 'features/web-devices', label: "Phones and tablets", description: "iPhones, iPads and other phones/tablets as button grids, through a web server on port 7483 with QR pairing. If a firewall is on, let the phone in, e.g. sudo ufw allow from 10.0.0.0/24 to any port 7483." })
