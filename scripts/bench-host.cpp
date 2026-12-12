// Standalone CLI harness only. The game has no native simulation module.
#include <hermes/hermes.h>
#include <jsi/jsi.h>
#include <chrono>
#include <fstream>
#include <iostream>
#include <sstream>

using namespace facebook;

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  try {
    auto vm = facebook::hermes::makeHermesRuntime();
    auto highResolutionTimer = jsi::Function::createFromHostFunction(
        *vm, jsi::PropNameID::forAscii(*vm, "timer"), 0,
        [](jsi::Runtime &, const jsi::Value &, const jsi::Value *,
           size_t) -> jsi::Value {
          auto elapsed = std::chrono::steady_clock::now().time_since_epoch();
          return std::chrono::duration<double, std::milli>(elapsed).count();
        });
    vm->global().setProperty(*vm, "timer", std::move(highResolutionTimer));

    std::ifstream input(argv[1], std::ios::binary);
    if (!input) return 3;
    std::ostringstream data;
    data << input.rdbuf();
    auto buffer = std::make_shared<jsi::StringBuffer>(data.str());
    vm->evaluateJavaScript(buffer, argv[1]);
    return 0;
  } catch (const std::exception &error) {
    std::cerr << error.what() << std::endl;
    return 1;
  }
}
