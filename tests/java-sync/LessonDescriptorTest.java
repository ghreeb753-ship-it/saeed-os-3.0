package org.saeedos.host;
public final class LessonDescriptorTest {
    public static void main(String[] args)throws Exception {
        String tag="<script type=\"application/json\" id=\"saeed-metadata\">",json="{\"title\":\"برمجة\"}";
        String big="<html>"+tag+json+"</script><!--"+"a".repeat(15*1024*1024)+"--></html>";
        if(!json.equals(LessonDescriptor.extract(big)))throw new AssertionError("large metadata");
        if(LessonDescriptor.extract("<html>ordinary</html>")!=null)throw new AssertionError("plain lesson");
        for(String bad:new String[]{tag+json+"</script>"+tag+json+"</script>", "<script id=\"saeed-metadata\">{}</script>",tag+" ".repeat(LessonDescriptor.MAX_METADATA+1)+"</script>",tag+json, "<html>\0</html>"}){
            try{LessonDescriptor.extract(bad);throw new AssertionError("accepted invalid metadata");}catch(java.io.IOException expected){}
        }
        System.out.println("Native metadata parser passed");
    }
}
