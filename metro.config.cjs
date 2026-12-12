const { getDefaultConfig } = require('expo/metro-config')
const config = getDefaultConfig(__dirname)
config.maxWorkers = 2
config.resolver.resolveRequest = (context, name, platform) =>
  context.resolveRequest(context, name === 'three' ? 'three/webgpu' : name, platform)
module.exports = config
