import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workspaceDefaults,normalizeWorkspace,resizeWorkspace,sidebarWidthFromPointer,sidebarKeyboardWidth,loadWorkspace,storeWorkspace} from '../apps/desktop-ui/src/workspace-layout.js';
test('workspace: valid defaults and malformed or out-of-range stored settings',()=>{
 assert.deepEqual(normalizeWorkspace(null),workspaceDefaults());
 assert.deepEqual(normalizeWorkspace({focus:'true',sidebarWidth:'320'}),workspaceDefaults());
 assert.deepEqual(normalizeWorkspace({focus:true,sidebarWidth:9999}),{focus:true,sidebarWidth:420});
 assert.deepEqual(resizeWorkspace({focus:true},0),{focus:true,sidebarWidth:180});
 assert.equal(normalizeWorkspace({sidebarWidth:Infinity}).sidebarWidth,238);
});
test('workspace: pointer resizing is bounded and follows RTL and LTR actual geometry',()=>{
 const r={left:100,right:1100};assert.equal(sidebarWidthFromPointer(r,350,false),250);assert.equal(sidebarWidthFromPointer(r,850,true),250);
 assert.equal(sidebarWidthFromPointer(r,1090,true),180);assert.equal(sidebarWidthFromPointer(r,0,true),420);
});
test('workspace: keyboard resizing supports both directions and endpoints',()=>{
 assert.equal(sidebarKeyboardWidth(238,'ArrowRight',false),254);assert.equal(sidebarKeyboardWidth(238,'ArrowLeft',true),254);
 assert.equal(sidebarKeyboardWidth(180,'ArrowRight',true),180);assert.equal(sidebarKeyboardWidth(400,'End',true),420);assert.equal(sidebarKeyboardWidth(300,'Home',false),180);assert.equal(sidebarKeyboardWidth(238,'Tab',false),null);
});
test('workspace: focus and width persist independently with safe storage failure',()=>{
 const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};
 assert.equal(storeWorkspace(storage,{focus:true,sidebarWidth:350}),true);assert.deepEqual(loadWorkspace(storage),{focus:true,sidebarWidth:350});
 const broken={getItem(){throw Error('denied')},setItem(){throw Error('denied')}};
 assert.deepEqual(loadWorkspace(broken),workspaceDefaults());assert.equal(storeWorkspace(broken,workspaceDefaults()),false);
});
test('workspace: trusted shell and native layout controls are wired; static evidence only',()=>{
 const html=readFileSync('apps/desktop-ui/src/index.html','utf8'),js=readFileSync('apps/desktop-ui/src/shell.js','utf8'),css=readFileSync('apps/desktop-ui/src/shell.css','utf8');
 for(const id of ['workspace-focus','workspace-full','workspace-reader','sidebar-splitter'])assert.ok(html.includes('id="'+id+'"')&&js.includes('#'+id));
 assert.match(html,/role="separator"/);assert.match(js,/setPointerCapture/);assert.match(js,/workspace\.mode/);assert.match(css,/focus-workspace/);
 const xaml=readFileSync('apps/windows/Host/MainWindow.xaml','utf8'),reader=readFileSync('apps/windows/Host/Reader.cs','utf8'),host=readFileSync('apps/windows/Host/MainWindow.xaml.cs','utf8');
 assert.match(xaml,/ResizeBehavior="PreviousAndNext"/);assert.match(xaml,/StackedClick/);assert.match(reader,/GridResizeDirection.Rows/);assert.match(reader,/GridResizeDirection.Columns/);assert.match(reader,/beforeReaderFull/);assert.match(reader,/PreviewKeyDown/);assert.match(xaml,/ReaderExitFull/);assert.match(reader,/ReaderLayoutPath/);assert.match(host,/workspace\.mode/);assert.match(host,/e.Source!=Origin/);
});
