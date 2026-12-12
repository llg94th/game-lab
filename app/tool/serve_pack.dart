// Dev helper: unzip a pack and serve it through the app's LocalGameServer, e.g.
//   dart run tool/serve_pack.dart ../../../../game-lab/packs/01-sand-funnel.zip
// then open the printed URL in a browser (phone-sized viewport) to check how a game renders.
import 'dart:io';

import 'package:archive/archive.dart' show ZipDecoder;
import 'package:gamelab/src/local_server.dart';
import 'package:path/path.dart' as p;

Future<void> main(List<String> args) async {
  final zip = File(args.single);
  final dir = await Directory.systemTemp.createTemp('gamelab_pack');
  for (final f in ZipDecoder().decodeBytes(await zip.readAsBytes()).files) {
    if (!f.isFile) continue;
    final out = File(p.join(dir.path, f.name));
    await out.parent.create(recursive: true);
    await out.writeAsBytes(f.readBytes()!);
  }
  final id = p.basenameWithoutExtension(zip.path);
  final server = await LocalGameServer.start(dir);
  stdout.writeln('serving ${server.uriFor('$id/index.html')}');
}
